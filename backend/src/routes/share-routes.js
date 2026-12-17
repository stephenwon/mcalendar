import { Router } from 'express';
import {
  approveShareRequest, cancelShare, createShareRequest, listShareRequests, listShares, rejectShareRequest, stopShare,
} from '../services/share-service.js';

export const shareRoutes = Router();

shareRoutes.get('/share-requests', async (req, res) => {
  res.json(await listShareRequests(req.userId, req.query));
});

shareRoutes.post('/share-requests', async (req, res) => {
  res.status(201).json(await createShareRequest(req.userId, req.body));
});

shareRoutes.post('/share-requests/:id/approve', async (req, res) => {
  await approveShareRequest(req.userId, req.params.id, req.body);
  res.status(204).end();
});

shareRoutes.post('/share-requests/:id/reject', async (req, res) => {
  await rejectShareRequest(req.userId, req.params.id);
  res.status(204).end();
});

shareRoutes.get('/shares', async (req, res) => {
  res.json(await listShares(req.userId));
});

shareRoutes.post('/shares/:id/cancel', async (req, res) => {
  await cancelShare(req.userId, req.params.id);
  res.status(204).end();
});

shareRoutes.post('/shares/:id/stop', async (req, res) => {
  await stopShare(req.userId, req.params.id);
  res.status(204).end();
});
