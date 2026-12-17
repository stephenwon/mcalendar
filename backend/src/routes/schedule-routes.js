import { Router } from 'express';
import { getSchedule, listCalendarSchedules, listSchedules } from '../services/schedule-query-service.js';
import {
  completeOccurrence, createSchedule, deleteSchedule, moveSchedule, uncompleteOccurrence, updateSchedule,
} from '../services/schedule-service.js';

export function createScheduleRoutes({ now }) {
  const router = Router();

  router.get('/', async (req, res) => {
    res.json(await listSchedules(req.userId, req.query, now()));
  });

  router.post('/', async (req, res) => {
    res.status(201).json(await createSchedule(req.userId, req.body));
  });

  // '/:id'보다 먼저 둔다
  router.get('/calendar', async (req, res) => {
    res.json(await listCalendarSchedules(req.userId, req.query, now()));
  });

  router.get('/:id', async (req, res) => {
    res.json(await getSchedule(req.userId, req.params.id, req.query, now()));
  });

  router.patch('/:id', async (req, res) => {
    res.json(await updateSchedule(req.userId, req.params.id, req.body));
  });

  router.delete('/:id', async (req, res) => {
    await deleteSchedule(req.userId, req.params.id);
    res.status(204).end();
  });

  router.post('/:id/move', async (req, res) => {
    res.json(await moveSchedule(req.userId, req.params.id, req.body));
  });

  router.put('/:id/completions/:occurrenceNo', async (req, res) => {
    await completeOccurrence(req.userId, req.params.id, req.params.occurrenceNo);
    res.status(204).end();
  });

  router.delete('/:id/completions/:occurrenceNo', async (req, res) => {
    await uncompleteOccurrence(req.userId, req.params.id, req.params.occurrenceNo);
    res.status(204).end();
  });

  return router;
}
