import {draftChecks} from './ai-draft.js';
import {validateDocument} from './domain.js';
import {pcaInputIssues} from './input-quality.js';
import {alignUnitsWithMaster} from './unit-matching.js';

// Validate the exact draft that will be saved, then invoke its persistence callback.
export async function saveValidatedDocument(doc, customers, products, save, {salesDraft=false}={}) {
  doc=alignUnitsWithMaster(doc,products);
  const validationError=validateDocument(doc);
  if(validationError)return {validationError};
  const issues=salesDraft && !doc.id ? draftChecks(doc,customers,products).blocking : pcaInputIssues(doc,customers,products);
  if(issues.length)return {issues};
  return {saved:await save(doc)};
}
