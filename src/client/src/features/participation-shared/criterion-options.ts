import type { CriterionOption } from "./CriterionSelect";
import type { PolicyDisplayText } from "./policy-display";

type Locale="vi"|"en";
type Metadata={criterionCode?:string;criterionDisplay?:PolicyDisplayText;categoryDisplay?:PolicyDisplayText;display?:PolicyDisplayText;category?:number};
const sectionPattern=/^([1-6]\.\d+)(?:\.|$)/;
export function criterionCode(ref:string|undefined) {return ref?sectionPattern.exec(ref.replace(/^(?:achievement|assessment):/,""))?.[1]:undefined;}
const unavailable=(locale:Locale)=>locale==="vi"?"Chưa có tên cấu hình":"Configuration name unavailable";
const missingCriterion=(locale:Locale)=>locale==="vi"?"Chưa có tên tiêu chí":"Criterion name unavailable";
const missingCategory=(locale:Locale)=>locale==="vi"?"Chưa có tên nhóm":"Category name unavailable";
function clean(text:string|undefined,identity?:string) {
 const s=text?.trim();
 // Do not present machine identifiers as meaningful labels. A numeric section code is rendered separately.
 if (!s||s===identity||/^(?:rule:|achievement:|assessment:|occurrence:)/.test(s)||/^[1-6]\.\d+\.[a-zA-Z0-9_.-]+$/.test(s)) return undefined;
 return s;
}
export function criterionText(locale:Locale,display:PolicyDisplayText|undefined,fallback?:string,identity?:string) {
 const translated=clean(display?.[locale]?.label,identity);
 if(translated)return translated;
 const other=clean(display?.en?.label,identity)??clean(fallback,identity);
 // Legacy text can still be meaningful. Mark it when the Vietnamese translation is absent.
 return other?(locale==="vi"?`${other} (chưa có bản dịch)`:other):unavailable(locale);
}
function prefix(code:string|undefined,text:string) {return code&&!(text===code||text.startsWith(code+" ")||text.startsWith(code+"–")||text.startsWith(code+". ")||text.startsWith(code+"-"))?`${code} – ${text}`:text;}
/** Exact value is opaque. Parent path is derived from explicit policy metadata, or canonical legacy section prefix only. */
export function criterionOption(locale:Locale,value:string,metadata:Metadata,fallback?:string,identity?:string,leafLabel?:string):CriterionOption {
 const code=criterionCode(metadata.criterionCode)??criterionCode(identity);
 const category=metadata.category??(code?Number(code.split(".")[0]):undefined);
 const groupName=clean(metadata.categoryDisplay?.[locale]?.label)??missingCategory(locale);
 const sectionName=clean(metadata.criterionDisplay?.[locale]?.label)??missingCriterion(locale);
 const title=locale==="vi"?"Tiêu chí":"Criterion";
 return {value,label:prefix(code,leafLabel??criterionText(locale,metadata.display,fallback,identity)),path:[
  {key:category?String(category):"other",label:category?`${title} ${category} – ${groupName}`:locale==="vi"?"Tiêu chí khác":"Other criteria"},
  {key:code??"legacy",label:code?prefix(code,sectionName):locale==="vi"?"Tiêu chí cũ / chưa có phân nhóm":"Legacy / ungrouped criteria"},
 ]};
}
