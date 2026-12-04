import { Router } from 'express';
import {
  getAnalysis,
  listAnalyses,
  queueStats,
  runAnalysis,
  runBatchAnalysis,
} from '../controllers/analysisController.ts';
import { requireAuth } from '../middleware/auth.ts';
import { validateBody } from '../middleware/validate.ts';
import { batchAnalysisBodySchema, runAnalysisBodySchema } from '../validators/analysisValidator.ts';

const router = Router();

router.use(requireAuth);

router.get('/', listAnalyses);
router.get('/queue/stats', queueStats);
router.post('/run', validateBody(runAnalysisBodySchema), runAnalysis);
router.post('/batch', validateBody(batchAnalysisBodySchema), runBatchAnalysis);
router.get('/:id', getAnalysis);

export default router;
