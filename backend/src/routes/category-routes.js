import { Router } from 'express';
import { createCategory, listCategories } from '../services/category-service.js';

export const categoryRoutes = Router();

categoryRoutes.get('/', async (req, res) => {
  res.json(await listCategories(req.userId));
});

categoryRoutes.post('/', async (req, res) => {
  res.status(201).json(await createCategory(req.userId, req.body));
});
