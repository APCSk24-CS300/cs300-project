"use client";

import { useEffect, useRef, useState, type AriaAttributes, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/libs/cn";
import { inputClasses } from "@/components/ui/TextInput";

export type CriterionBranch = { key:string; label:string };
export type CriterionOption = { value:string; label:string; path?:readonly CriterionBranch[]; disabled?:boolean };
type Props = AriaAttributes & { id?:string; value:string | readonly string[]; placeholder?:string; disabled?:boolean; className?:string; options:CriterionOption[]; onValueChange:(value:string)=>void; renderHeader?:(actions:{choose:(option:CriterionOption)=>void; reveal:(option:CriterionOption)=>void})=>ReactNode };
type TreeNode = { key:string; order:string; label:string; children:Map<string,TreeNode>; leaves:CriterionOption[] };

function buildTree(options:CriterionOption[]) {
 const root:TreeNode={key:"",order:"",label:"",children:new Map(),leaves:[]};
 for (const option of options) {
  let node=root;
  for (const branch of option.path??[]) {
   const key=JSON.stringify([node.key,branch.key]);
   let child=node.children.get(key);
   if (!child) { child={key,order:branch.key,label:branch.label,children:new Map(),leaves:[]};node.children.set(key,child); }
   node=child;
  }
  node.leaves.push(option);
 }
 return root;
}
const ordered=(nodes:Map<string,TreeNode>)=>[...nodes.values()].sort((a,b)=>a.order.localeCompare(b.order,undefined,{numeric:true}));
function selectedPath(option:CriterionOption|undefined) {
 let key="";
 return (option?.path??[]).map(branch=>(key=JSON.stringify([key,branch.key])));
}

/** One disclosure tree. Only actual authorized options are selectable; parent labels are never submitted. */
export function CriterionSelect({options,value,placeholder,onValueChange,disabled,className,id,renderHeader,"aria-required":_required,...aria}:Props) {
 const [open,setOpen]=useState(false), [expanded,setExpanded]=useState<string[]>([]);
 const root=useRef<HTMLDivElement>(null), trigger=useRef<HTMLButtonElement>(null), panel=useRef<HTMLDivElement>(null);
 const multiple=typeof value !== "string";
 const chosen=(option:CriterionOption)=>multiple ? value.includes(option.value) : option.value===value;
 const selected=options.filter(chosen);
 const caption=selected.map(option=>option.label).join(", ") || placeholder || options[0]?.label || "—";
 const tree=buildTree(options);
 useEffect(()=>{
  if(!open)return;
  const close=(event:PointerEvent)=>{if(!root.current?.contains(event.target as Node))setOpen(false);};
  document.addEventListener("pointerdown",close);return()=>document.removeEventListener("pointerdown",close);
 },[open]);
 function show() { setExpanded(selected.flatMap(selectedPath));setOpen(true); }
 function choose(option:CriterionOption) { if(option.disabled||disabled)return;onValueChange(option.value);if(multiple)return;setOpen(false);trigger.current?.focus(); }
 function keydown(event:KeyboardEvent<HTMLDivElement>) {
  if(event.key==="Escape"&&open){event.preventDefault();event.stopPropagation();setOpen(false);trigger.current?.focus();return;}
  if(!open||!panel.current||!["ArrowDown","ArrowUp","Home","End"].includes(event.key))return;
  const buttons=Array.from(panel.current.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
  if(!buttons.length)return;
  event.preventDefault();const index=buttons.indexOf(document.activeElement as HTMLButtonElement);
  const next=event.key==="Home"?0:event.key==="End"?buttons.length-1:event.key==="ArrowDown"?(index+1)%buttons.length:(index<=0?buttons.length-1:index-1);
  buttons[next]?.focus();
 }
 const rowClass="flex w-full items-start justify-between gap-2 rounded-md py-2.5 pr-3 text-left text-sm text-heading hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60";
 function leaf(option:CriterionOption,depth=0) {
  return <button type="button" key={option.value} data-criterion-value={option.value} disabled={option.disabled} aria-pressed={chosen(option)}
   onClick={()=>choose(option)} style={{paddingLeft:12+depth*20}} className={cn(rowClass,chosen(option)&&"bg-primary/10 font-medium text-primary")}>
    <span className="min-w-0 break-words">{option.label}</span>{chosen(option)&&<span aria-hidden="true" className="shrink-0 text-primary">✓</span>}
   </button>;
 }
 function branch(node:TreeNode,depth:number) {
  // Category nodes always disclose. A section with one offered configuration is the selectable row.
  // Its label is the exact configuration label (including level/points where applicable), not a different parent identity.
  if(depth>0&&node.children.size===0&&node.leaves.length===1)return leaf(node.leaves[0]!,depth);
  const shown=expanded.includes(node.key);
  return <div key={node.key}>
   <button type="button" data-criterion-branch="true" aria-expanded={shown}
    onClick={()=>setExpanded(old=>old.includes(node.key)?old.filter(key=>key!==node.key):[...old,node.key])}
    style={{paddingLeft:12+depth*20}} className={cn(rowClass,depth===0?"font-semibold":"font-medium")}>
    <span className="min-w-0 break-words">{node.label}</span><span aria-hidden="true" className="shrink-0 text-text-muted">{shown?"▾":"▸"}</span>
   </button>
   {shown&&<div role="group" aria-label={node.label}>
     {ordered(node.children).map(child=>branch(child,depth+1))}{node.leaves.map(option=>leaf(option,depth+1))}
   </div>}
  </div>;
 }
 return <div ref={root} data-criterion-select="true" className="relative min-w-0" onKeyDown={keydown} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setOpen(false);}}>
  <button ref={trigger} type="button" id={id} {...aria} aria-expanded={open&&!disabled} disabled={disabled} onClick={()=>open?setOpen(false):show()}
   className={cn(inputClasses,"flex items-center justify-between gap-2 text-left",open&&"border-primary",!value.length&&"text-placeholder",className)}>
   <span className="min-w-0 truncate" title={caption}>{caption}</span><span aria-hidden="true">{open?"▴":"▾"}</span>
  </button>
  {open&&!disabled&&<div ref={panel} className="absolute z-30 mt-1 max-h-[min(55vh,24rem)] w-full overflow-y-auto overscroll-contain rounded-lg border border-divider bg-surface p-1 shadow-lg">
   {renderHeader?.({choose: option => { const exact=options.find(item=>item.value===option.value); if(exact)choose(exact); }, reveal: option => { const exact=options.find(item=>item.value===option.value); if(exact&&!exact.disabled){setExpanded(selectedPath(exact));} }})}
   <div>{tree.leaves.map(option=>leaf(option))}{ordered(tree.children).map(node=>branch(node,0))}</div>
  </div>}
 </div>;
}
