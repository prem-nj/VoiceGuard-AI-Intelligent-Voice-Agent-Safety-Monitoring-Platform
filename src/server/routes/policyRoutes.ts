import { Router } from 'express';
import {
  createPolicy,
  deletePolicy,
  getPolicy,
  listPolicies,
  togglePolicy,
  updatePolicy,
} from '../controllers/policyController.ts';
import { requireAuth, requireRole } from '../middleware/auth.ts';
import { validateBody, validateQuery } from '../middleware/validate.ts';
import {
  createPolicySchema,
  listPoliciesQuerySchema,
  togglePolicySchema,
  updatePolicySchema,
} from '../validators/policyValidator.ts';

const router = Router();

router.use(requireAuth);

router.get('/', validateQuery(listPoliciesQuerySchema), listPolicies);
router.get('/:id', getPolicy);
router.post('/', requireRole('admin'), validateBody(createPolicySchema), createPolicy);
router.patch('/:id', requireRole('admin'), validateBody(updatePolicySchema), updatePolicy);
router.patch('/:id/toggle', requireRole('admin'), validateBody(togglePolicySchema), togglePolicy);
router.delete('/:id', requireRole('admin'), deletePolicy);

export default router;
