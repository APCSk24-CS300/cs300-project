import { expect, it } from 'vitest';
import { discoveryCriteria } from './discoveryCriteria';

it('groups all published variants by handbook identity, in either language, independent of row order', () => {
 const section = { sectionCode:'3.1',categoryCode:'3',sectionEn:'Competitions',sectionVi:'Cuộc thi',
  categoryEn:'Community',categoryVi:'Cộng đồng',label:'First rule' };
 const rows = [{ ...section,value:'97' },{ ...section,value:'14',label:'Another rule' },
  { ...section,sectionCode:'3.10',value:'22' }];
 const options = discoveryCriteria(rows,'en');
 expect(options.map(option=>option.value)).toEqual(['14,97','22']);
 expect(options[0]?.label).toBe('3.1 Competitions');
 expect(options[0]?.path).toEqual([{key:'3',label:'3 Community'}]);
 const vi = discoveryCriteria(rows.reverse(),'vi');
 expect(vi[0]?.value).toBe('14,97');
 expect(vi[0]?.label).toBe('3.1 Cuộc thi');
 expect(vi[0]?.path?.[0]?.label).toBe('3 Cộng đồng');
 expect(discoveryCriteria([],'en')).toEqual([]);
});
