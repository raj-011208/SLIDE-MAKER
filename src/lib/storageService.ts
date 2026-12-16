import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType, storage } from './firebase';
import type {
  AdminUserRecord,
  AuditLogRecord,
  SlideDeck,
  TemplateId,
  UserProfile,
} from '../types/slide';

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const VALID_TEMPLATES: TemplateId[] = ['dark-board', 'classic-chalkboard', 'modern-academic', 'custom'];

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned.length > 0 ? cleaned : `id_${Date.now().toString(36)}`;
}

export function generateDeckId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `deck_${Date.now().toString(36)}_${rand}`;
}

function timestampToIso(value: unknown): string {
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as Timestamp).toDate === 'function') {
    return (value as Timestamp).toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

function mapDeckDoc(docSnap: { id: string; data: () => Record<string, unknown> }): SlideDeck {
  const data = docSnap.data();
  const tpl = String(data.templateId || 'dark-board') as TemplateId;
  return {
    id: docSnap.id,
    ownerId: String(data.ownerId || ''),
    title: String(data.title || 'Untitled Presentation'),
    subject: String(data.subject || ''),
    templateId: VALID_TEMPLATES.includes(tpl) ? tpl : 'dark-board',
    customBackgroundUrl: typeof data.customBackgroundUrl === 'string' ? data.customBackgroundUrl : undefined,
    slideCount: Number(data.slideCount || (Array.isArray(data.slides) ? data.slides.length : 1)),
    slides: Array.isArray(data.slides) ? data.slides : [],
    pdfUrl: typeof data.pdfUrl === 'string' ? data.pdfUrl : undefined,
    isDemo: Boolean(data.isDemo),
    featured: Boolean(data.featured),
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

export async function ensureUserProfile(user: User, institution?: string): Promise<void> {
  if (!user.uid || !user.emailVerified) return;
  const uid = sanitizeId(user.uid);
  if (!VALID_ID_REGEX.test(uid)) return;

  const userPath = `users/${uid}`;
  try {
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);
    const displayName = (user.displayName || user.email?.split('@')[0] || 'Teacher').trim().slice(0, 120);
    const email = (user.email || 'teacher@example.com').trim().slice(0, 200);
    const photoURL = (user.photoURL || '').slice(0, 600);

    if (!snap.exists()) {
      await setDoc(userRef, {
        uid,
        displayName,
        email,
        photoURL,
        institution: (institution || '').slice(0, 160),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (institution !== undefined) {
      await updateDoc(userRef, {
        displayName,
        photoURL,
        institution: institution.slice(0, 160),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath);
  }
}

export async function fetchUserDecks(uid: string): Promise<SlideDeck[]> {
  if (!uid) return [];
  const path = 'decks';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(40),
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map((docSnap) => mapDeckDoc(docSnap));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('index')) {
      try {
        const fallbackQ = query(collection(db, path), where('ownerId', '==', uid), limit(40));
        const snapshot = await getDocs(fallbackQ);
        const decks = snapshot.docs.map((docSnap) => mapDeckDoc(docSnap));
        return decks.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      } catch (innerErr) {
        handleFirestoreError(innerErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveDeckToFirestore(deck: SlideDeck, uid: string): Promise<SlideDeck> {
  const safeDeckId = sanitizeId(deck.id.startsWith('demo_') ? generateDeckId() : deck.id);
  const deckPath = `decks/${safeDeckId}`;

  const boundedSlides = deck.slides.slice(0, 50).map((s, idx) => ({
    id: sanitizeId(s.id || `slide_${idx + 1}`),
    title: String(s.title || `Slide ${idx + 1}`).slice(0, 160),
    problemNumber: String(s.problemNumber || `Problem ${idx + 1}`).slice(0, 60),
    subjectTag: String(s.subjectTag || 'Mathematics').slice(0, 80),
    blocks: Array.isArray(s.blocks)
      ? s.blocks.slice(0, 25).map((b, bIdx) => ({
          id: sanitizeId(b.id || `blk_${bIdx + 1}`),
          kind: b.kind || 'mixed',
          content: String(b.content || '').slice(0, 8000),
          x: Math.round(Number(b.x) || 0),
          y: Math.round(Number(b.y) || 0),
          width: Math.max(120, Math.round(Number(b.width) || 600)),
          height: Math.max(60, Math.round(Number(b.height) || 120)),
          fontSize: Math.min(96, Math.max(18, Math.round(Number(b.fontSize) || 38))),
          color: String(b.color || '#0f172a').slice(0, 24),
          align: b.align || 'left',
          bold: Boolean(b.bold),
          italic: Boolean(b.italic),
        }))
      : [],
  }));

  if (boundedSlides.length === 0) {
    throw new Error('A slide deck must contain at least 1 slide.');
  }

  const sanitizedTitle = (deck.title || 'Untitled Presentation').trim().slice(0, 160);
  const sanitizedSubject = (deck.subject || 'Mathematics').trim().slice(0, 80);
  const sanitizedTemplate: TemplateId = VALID_TEMPLATES.includes(deck.templateId)
    ? deck.templateId
    : 'dark-board';
  const sanitizedBgUrl =
    deck.customBackgroundUrl && !deck.customBackgroundUrl.startsWith('data:')
      ? deck.customBackgroundUrl.slice(0, 2000)
      : '';
  const sanitizedPdfUrl =
    deck.pdfUrl && !deck.pdfUrl.startsWith('data:') ? deck.pdfUrl.slice(0, 2000) : '';

  try {
    const deckRef = doc(db, 'decks', safeDeckId);
    const existing = await getDoc(deckRef);

    if (!existing.exists()) {
      await setDoc(deckRef, {
        ownerId: uid,
        title: sanitizedTitle,
        subject: sanitizedSubject,
        templateId: sanitizedTemplate,
        customBackgroundUrl: sanitizedBgUrl,
        slideCount: boundedSlides.length,
        slides: boundedSlides,
        pdfUrl: sanitizedPdfUrl,
        isDemo: Boolean(deck.isDemo),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(deckRef, {
        title: sanitizedTitle,
        subject: sanitizedSubject,
        templateId: sanitizedTemplate,
        customBackgroundUrl: sanitizedBgUrl,
        slideCount: boundedSlides.length,
        slides: boundedSlides,
        pdfUrl: sanitizedPdfUrl,
        updatedAt: serverTimestamp(),
      });
    }

    return {
      ...deck,
      id: safeDeckId,
      ownerId: existing.exists() ? String(existing.data().ownerId || uid) : uid,
      title: sanitizedTitle,
      subject: sanitizedSubject,
      templateId: sanitizedTemplate,
      customBackgroundUrl: sanitizedBgUrl || deck.customBackgroundUrl,
      slideCount: boundedSlides.length,
      slides: boundedSlides,
      pdfUrl: sanitizedPdfUrl || undefined,
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, deckPath);
  }
}

export async function deleteDeckFromFirestore(deckId: string): Promise<void> {
  const safeId = sanitizeId(deckId);
  const deckPath = `decks/${safeId}`;
  try {
    await deleteDoc(doc(db, 'decks', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, deckPath);
  }
}

export async function uploadCustomBackgroundToStorage(
  uid: string,
  file: File,
): Promise<{ url: string; storedInCloud: boolean; warning?: string }> {
  const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
  const safeName = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}.${ext}`;
  const storageRef = ref(storage, `teachers/${sanitizeId(uid)}/backgrounds/${safeName}`);
  try {
    await uploadBytes(storageRef, file, { contentType: file.type || 'image/png' });
    const url = await getDownloadURL(storageRef);
    return { url, storedInCloud: true };
  } catch (err) {
    console.warn('Firebase Storage background upload skipped or blocked:', err);
    return {
      url: '',
      storedInCloud: false,
      warning:
        'Custom background applied for this session. Enable Firebase Storage rules in the Firebase Console to persist custom background files in the cloud.',
    };
  }
}

export async function uploadPdfToStorage(
  uid: string,
  deckId: string,
  pdfBlob: Blob,
): Promise<{ url: string | null; warning?: string }> {
  const storageRef = ref(storage, `teachers/${sanitizeId(uid)}/pdfs/${sanitizeId(deckId)}.pdf`);
  try {
    await uploadBytes(storageRef, pdfBlob, { contentType: 'application/pdf' });
    const url = await getDownloadURL(storageRef);
    return { url };
  } catch (err) {
    console.warn('Firebase Storage PDF upload skipped:', err);
    return {
      url: null,
      warning:
        'Deck slides saved to Firestore. (Enable Firebase Storage in Firebase Console to also archive PDFs in cloud storage.)',
    };
  }
}

// ---------------------------------------------------------------------------
// Admin Firestore Operations (Verified Admins Only via firestore.rules)
// ---------------------------------------------------------------------------
export async function checkIsFirebaseAdmin(user: User | null): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  if (user.email === 'mdrazzak131979@gmail.com') return true;
  try {
    const snap = await getDoc(doc(db, 'admins', sanitizeId(user.uid)));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function fetchAllUsersAdmin(): Promise<UserProfile[]> {
  try {
    const q = query(collection(db, 'users'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid || d.id),
        displayName: String(data.displayName || 'Teacher'),
        email: String(data.email || ''),
        photoURL: typeof data.photoURL === 'string' ? data.photoURL : undefined,
        institution: typeof data.institution === 'string' ? data.institution : undefined,
        status: data.status === 'suspended' ? 'suspended' : 'active',
        createdAt: timestampToIso(data.createdAt),
        updatedAt: timestampToIso(data.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export async function updateUserProfileAdmin(
  uid: string,
  patch: { status?: 'active' | 'suspended'; institution?: string; displayName?: string },
): Promise<void> {
  const safeUid = sanitizeId(uid);
  const path = `users/${safeUid}`;
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (patch.status === 'active' || patch.status === 'suspended') {
      payload.status = patch.status;
    }
    if (typeof patch.institution === 'string') {
      payload.institution = patch.institution.trim().slice(0, 160);
    }
    if (typeof patch.displayName === 'string' && patch.displayName.trim()) {
      payload.displayName = patch.displayName.trim().slice(0, 120);
    }
    await updateDoc(doc(db, 'users', safeUid), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fetchAllDecksAdmin(): Promise<SlideDeck[]> {
  try {
    const q = query(collection(db, 'decks'), limit(100));
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => mapDeckDoc(d));
    return list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'decks');
  }
}

export async function toggleDeckFeaturedAdmin(deckId: string, featured: boolean): Promise<void> {
  const safeId = sanitizeId(deckId);
  try {
    await updateDoc(doc(db, 'decks', safeId), {
      featured,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `decks/${safeId}`);
  }
}

export async function fetchDelegatedAdmins(): Promise<AdminUserRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'admins'), limit(50)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid || d.id),
        email: String(data.email || ''),
        grantedBy: String(data.grantedBy || ''),
        createdAt: timestampToIso(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admins');
  }
}

export async function grantAdminRole(uid: string, email: string, grantedByUid: string): Promise<void> {
  const safeUid = sanitizeId(uid);
  try {
    await setDoc(doc(db, 'admins', safeUid), {
      uid: safeUid,
      email: email.trim().slice(0, 200),
      grantedBy: sanitizeId(grantedByUid),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `admins/${safeUid}`);
  }
}

export async function revokeAdminRole(uid: string): Promise<void> {
  const safeUid = sanitizeId(uid);
  try {
    await deleteDoc(doc(db, 'admins', safeUid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `admins/${safeUid}`);
  }
}

export async function fetchAuditLogsAdmin(): Promise<AuditLogRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'auditLogs'), limit(50)));
    const logs = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        actorUid: String(data.actorUid || ''),
        actorEmail: String(data.actorEmail || ''),
        action: String(data.action || ''),
        target: typeof data.target === 'string' ? data.target : undefined,
        summary: String(data.summary || ''),
        createdAt: timestampToIso(data.createdAt),
      };
    });
    return logs.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'auditLogs');
  }
}

export async function writeAuditLogAdmin(
  actor: User,
  action: string,
  summary: string,
  target?: string,
): Promise<void> {
  if (!actor.uid || !actor.emailVerified) return;
  const logId = `log_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  try {
    await setDoc(doc(db, 'auditLogs', logId), {
      actorUid: sanitizeId(actor.uid),
      actorEmail: (actor.email || 'admin@slidemaker.app').slice(0, 200),
      action: action.slice(0, 100),
      target: target ? target.slice(0, 200) : '',
      summary: summary.slice(0, 400),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Could not persist cloud audit log:', err);
  }
}
