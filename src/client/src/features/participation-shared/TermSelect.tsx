"use client";
import { useId } from "react";
import { semesterLabel } from "./semester-label";
type Option = {value:string;label:string};
export function TermSelect({label,value,options,onChange,disabled}: {label:string;value:string;options:Option[];onChange:(value:string)=>void;disabled?:boolean}) {
 const id=useId();
 return <div className="relative min-w-36 rounded-lg border border-divider bg-surface focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/70 sm:min-w-44">
  <label htmlFor={id} className="pointer-events-none absolute left-3 top-2 text-xs text-text-muted">{label}</label>
  <select id={id} value={value} onChange={e=>onChange(e.target.value)} disabled={disabled}
    className="w-full rounded-lg bg-transparent pb-2 pl-3 pr-7 pt-6 text-base text-heading outline-none disabled:opacity-60">
   {options.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}
  </select>
 </div>;
}
export function shortYear(value:string) {return /^\d{4}-\d{4}$/.test(value) ? value.slice(2,4)+"-"+value.slice(7,9) : value;}
export function shortTerm(name:string,locale:"vi"|"en",year:string) {
 const label=semesterLabel(name,locale,year);
 return /^(?:Semester|Học kỳ) [123]\/\d{4}-\d{4}$/.test(label) ? label.split("/")[0] : label;
}
