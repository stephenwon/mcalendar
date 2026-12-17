import { Router } from 'express';
import { checkHealth } from '../services/health-service.js';

export const healthRoutes = Router();

healthRoutes.get('/', async (req, res) => {
  const health = await checkHealth();
  res.status(health.status === 'ok' ? 200 : 503).json(health);
});
