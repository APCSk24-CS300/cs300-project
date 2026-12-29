import { fireEvent, type screen } from "@testing-library/react";

/** Select the exact offered leaf by walking real disclosure controls (not by setting component state). */
export async function pickCriterion(container:Pick<typeof screen,"findByLabelText">,label:string,value:string) {
 const trigger=await container.findByLabelText(label);
 const root=trigger.closest('[data-criterion-select]');
 if(!root)throw new Error('Criterion tree missing: '+label);
 if(trigger.getAttribute('aria-expanded')!=='true')fireEvent.click(trigger);
 for(let i=0;i<1000;i++) {
  const leaf=Array.from(root.querySelectorAll<HTMLButtonElement>('button[data-criterion-value]')).find(node=>node.dataset.criterionValue===value);
  if(leaf) {if(leaf.disabled)throw new Error('Criterion is disabled');fireEvent.click(leaf);return;}
  const next=root.querySelector<HTMLButtonElement>('button[data-criterion-branch][aria-expanded="false"]');
  if(!next)break;
  fireEvent.click(next);
 }
 throw new Error('Criterion leaf was not offered: '+value);
}
