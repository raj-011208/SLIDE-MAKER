import serverless from 'serverless-http';
import { createApiApp } from '../../apiApp';

const app = createApiApp();

export const handler = serverless(app);
