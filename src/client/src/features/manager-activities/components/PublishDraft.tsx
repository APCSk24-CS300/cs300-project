import { type ComponentProps, useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { inputClasses } from "@/components/ui/TextInput";
import { FormField } from "@/components/ui/FormField";
import { CriterionSelect, type CriterionOption } from "@/features/participation-shared/CriterionSelect";
import { criterionOption, criterionText } from "@/features/participation-shared/criterion-options";
import type { PolicyDisplayText } from "@/features/participation-shared/policy-display";

import { useAsyncResource } from "@/hooks/useAsyncResource";
import { attendanceApi } from "@/features/manager-participation/attendance-api";
import { managerActivityService } from "../services/manager-activity.service";
import { NavItemIcon } from "@/components/icons/NavIcons";
import { isApiError } from "@/libs/api-client";
import { trainingSectionService } from "../services/training-section.service";
import type { TrainingSectionSuggestionResult, VersionedActivity } from "../types/manager-activities";

function labels(item:{vi?:{label:string;description?:string};en?:{label:string;description?:string}}):PolicyDisplayText {
 return {vi:{label:item.vi?.label??"",description:item.vi?.description??null},en:{label:item.en?.label??"",description:item.en?.description??null}};
}

export type PublicationAction = { id: string; version: number; execute: () => Promise<VersionedActivity> };

export function PublishDraft({ id, version, disabled, onPrepared, title = "", description = "" }: {
  id: string;
  version: number;
  disabled: boolean;
  title?: string;
  description?: string;
  onPrepared: (action: PublicationAction | null) => void;
}) {
  const locale = useLocale() === "vi" ? "vi" : "en";
  const t = useTranslations("participationScoring");
  const resource = useAsyncResource(() => attendanceApi.scoringOptions(id), [id, version]);
  const options = resource.data;
  const [selection, setSelection] = useState("");
  const refs = useRef(new Map<string, string>());
  const available = options?.state === "available" && options.activityVersion === version ? options : undefined;
  const rule = available?.rules.find(item => selection === "rule:" + item.ruleKey && available?.sections?.some(section=>section.sectionKey===item.sectionKey&&section.ruleKeys.includes(item.ruleKey)));
  const mode = available?.noBaseModes?.includes("participation_only") && selection === "participation_only" ? "participation_only" as const : undefined;
  const digest = available?.packageDigest;
  const ready = Boolean(available && /^[a-f0-9]{64}$/.test(digest ?? "") && (rule || mode));
  // Required audit metadata describes the actual UI action; not a fabricated manager comment.
  const reason = rule ? "Manager selected the participation scoring rule in the activity form."
    : "Manager selected no participation points in the activity form.";
  const fieldLabel = locale === "vi" ? "Mục quy định tính điểm rèn luyện" : "Participation scoring criterion";

  const execute = useCallback(async () => {
    if (!available || !digest || !ready || (!rule && !mode)) throw new Error("Scoring selection is unavailable");
    const { semesterId, policyKey, interpretationRevision } = available;
    const fields = { semesterId, policyKey, interpretationRevision, packageDigest: digest, reason };
    const intent = JSON.stringify([fields, selection]);
    const publicationRef = refs.current.get(intent) ?? crypto.randomUUID();
    refs.current.set(intent, publicationRef);
    const base = { ...fields, publicationRef };
    if (rule) return managerActivityService.publish(id, version, { ...base, mode: "required_numeric_base", ruleKey: rule.ruleKey });
    if (mode) return managerActivityService.publish(id, version, { ...base, mode });
    throw new Error("Scoring selection is unavailable");
  }, [available, digest, ready, rule, mode, reason, selection, id, version]);
  useEffect(() => {
    onPrepared(ready ? { id, version, execute } : null);
    return () => onPrepared(null);
  }, [onPrepared, ready, id, version, execute]);

  const placeholder = locale === "vi" ? "Chọn mục" : "Choose a criterion";
  const choices:CriterionOption[] = available && digest ? [
    {value:"",label:placeholder},
    ...(available.noBaseModes?.includes("participation_only") ? [{value:"participation_only",label:t("participation_only")}] : []),
    ...(available.sections??[]).flatMap(section=>available.rules.filter(item=>item.sectionKey===section.sectionKey&&section.ruleKeys.includes(item.ruleKey)).map(item=>
      criterionOption(locale,"rule:"+item.ruleKey,{criterionCode:section.sectionKey,category:section.category,categoryDisplay:section.categoryDisplay,criterionDisplay:labels(section),display:labels(item)},undefined,item.ruleKey,
        t("points",{rule:criterionText(locale,labels(item),undefined,item.ruleKey),points:item.points}))
    ))
  ] : [];
  const status = resource.status === "loading" ? t("loading") : resource.status === "forbidden" ? t("forbidden") :
    options && options.state !== "available" && options.state !== "bound" ? t(options.state) : t("unavailable");
  return <FormField label={fieldLabel} size="comfortable" required>
    {resource.status === "error" ?
      <RetryCriterion aria-label={fieldLabel} disabled={disabled} onClick={resource.retry}>{t("reload")}</RetryCriterion> :
      <CriterionSelect aria-label={fieldLabel} value={selection} onValueChange={setSelection}
        disabled={disabled||!available||!digest} options={choices.length?choices:[{value:"",label:status}]}
        renderHeader={available && digest ? actions => <BaseSuggestions key={JSON.stringify([available.policyKey,digest,title,description])}
          title={title} description={description} choices={choices} {...actions}/> : undefined}/>}
  </FormField>;
}

/** AI suggests sections, never scoring rules or permission. Match only the current server-offered choices.
 * The legacy suggestion service may index an older policy: matching section/category is only a navigation hint.
 * The displayed labels and selectable rule IDs always come from the current publication options.
 */
function BaseSuggestions({title,description,choices,choose,reveal}:{title:string;description:string;choices:CriterionOption[];
 choose:(option:CriterionOption)=>void;reveal:(option:CriterionOption)=>void}) {
 const t=useTranslations("managerActivities.trainingSection");
 const locale=useLocale();
 const [state,setState]=useState<"idle"|"loading"|"done"|"error">("idle");
 const [result,setResult]=useState<TrainingSectionSuggestionResult>();
 const [until,setUntil]=useState(0),[now,setNow]=useState(()=>Date.now());
 const busy=until>now;
 const mounted=useRef(true), pending=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;}},[]);
 useEffect(()=>{if(!busy)return;const timer=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(timer);},[busy]);
 async function ask() {
  if(pending.current||busy||description.trim().length<20)return;
  pending.current=true;setState("loading");setResult(undefined);
  try {
   const response=await trainingSectionService.suggest({...(title.trim()?{title:title.trim().slice(0,200)}:{}),description:description.trim().slice(0,5000)});
   if(mounted.current){setResult(response);setState("done");}
  }catch(error){
   if(!mounted.current)return;
   if(isApiError(error)&&error.status===429){const seconds=Number(error.retryAfterSeconds??error.body.retryAfterSeconds??30);const time=Date.now();setNow(time);setUntil(time+1000*(Number.isFinite(seconds)?Math.max(1,Math.ceil(seconds)):30));setState("idle");}
   else setState("error");
  }finally{pending.current=false;}
 }
 const seen=new Set<string>();
 const suggestions=(result?.suggestions??[]).flatMap(suggestion=>{
  const eligible=choices.filter(option=>!option.disabled&&option.value.startsWith("rule:")&&option.path?.[0]?.key===String(suggestion.category)&&option.path?.[1]?.key===suggestion.sectionKey);
  if(!eligible.length||seen.has(suggestion.sectionKey))return [];
  seen.add(suggestion.sectionKey);return [{suggestion,eligible,label:eligible[0]!.path![1]!.label}];
 }).slice(0,3);
 return <div className="border-b border-divider pb-1 mb-1">
  <button type="button" className="flex w-full items-center gap-2 rounded-md px-3 py-2.5 text-left text-sm font-semibold text-primary hover:bg-surface-muted disabled:opacity-60" disabled={state==="loading"||busy||description.trim().length<20}
   onClick={()=>void ask()}><NavItemIcon id="assistant" className="size-4 shrink-0"/>{state==="loading"?t("finding"):busy?t("busyButton",{seconds:Math.max(1,Math.ceil((until-now)/1000))}):t("suggest")}</button>
  {description.trim().length<20&&<p className="px-3 pb-1 text-xs text-text-muted">{t("tooShort",{count:20})}</p>}
  {state==="error"&&<p role="status" className="px-3 pb-1 text-xs text-text-muted">{t("unavailable")}</p>}
  {state==="done"&&<>
   {result?.status==="index_not_ready"?<p role="status" className="px-3 pb-1 text-xs text-text-muted">{t("indexNotReady")}</p>:
   suggestions.length===0?<p role="status" className="px-3 pb-1 text-xs text-text-muted">{t("noMatch")}</p>:
   <div><p className="px-3 py-1 text-xs font-medium text-text-muted">{t("suggested")}</p>
    {result?.status==="no_match"&&<p className="px-3 pb-1 text-xs text-text-muted">{t("closest")}</p>}
    {suggestions.map(({suggestion,eligible,label})=><button type="button" key={suggestion.sectionKey} className="flex w-full items-start justify-between gap-2 rounded-md px-3 py-2 text-left text-sm hover:bg-surface-muted" onClick={()=>eligible.length===1?choose(eligible[0]!):reveal(eligible[0]!)}>
     <span>{label}<span className="block text-xs text-text-muted">{t(suggestion.confidence)}</span></span>
     {eligible.length>1&&<span className="shrink-0 text-xs text-text-muted">{locale==="vi"?"Mở cấu hình ▾":"Expand options ▾"}</span>}
    </button>)}
   </div>}
  </>}
 </div>;
}

// FormField supplies aria-required for inputs. The retry action is a button.
function RetryCriterion({ "aria-required": _required, ...props }: ComponentProps<"button">) {
  return <button type="button" className={inputClasses} {...props} />;
}
