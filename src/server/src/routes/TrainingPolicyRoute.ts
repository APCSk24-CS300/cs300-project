import { Router } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import type { TrainingPolicyRepository } from '../repositories/TrainingPolicyRepository.ts';
import { fail } from '../helper/adminResponses.ts';
/** Read-only, reviewed-evidence preview. Never accepts browser-submitted points. */
export function createTrainingPolicyRoute(store: Pick<TrainingPolicyRepository,'preview'>, access: AdminAccess): Router {
 const router=Router();
 router.all('/:studentId/:semesterId',access.method(['GET']),...access.permission('reports.view'),async(req,res)=>{
  const studentId=String(req.params.studentId), semester=String(req.params.semesterId);
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(studentId)||!/^\d{1,9}$/.test(semester)) return fail(res,422,'VALIDATION_ERROR','Choose valid student and semester identifiers');
  try {
   const result=await store.preview(studentId,Number(semester));
   if(!result) return fail(res,404,'NOT_FOUND','Student or semester not found');
   res.json({success:true,data:result});
  } catch {
   // Do not log evidence, student identity or personal circumstances.
   return fail(res,409,'ASSESSMENT_REVIEW_REQUIRED','The assessment is unavailable or its evidence requires review');
  }
 });
 return router;
}
