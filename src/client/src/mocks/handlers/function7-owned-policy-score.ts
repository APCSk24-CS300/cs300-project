import { http, type HttpResponseResolver } from "msw";
import { withAuth } from "@/mocks/handlers/guards";
import { mockStudentSemesters } from "@/mocks/handlers/function7-history";
import { fail, ok } from "@/mocks/utils/envelope";
import { apiUrl, permissionsOf } from "@/mocks/utils/shape";
import type { components } from "@/types/openapi.gen";

type Summary = components["schemas"]["F7PolicyScoreSummary"];
type Contribution = components["schemas"]["F7PolicyScoreContribution"];
const headers={ "Cache-Control":"no-store" };
const problem=(status:number,code:string)=>fail(status,code,code,undefined,headers);
const reason="orientation_override";
const source=(contributionId:string,category:number,sectionKey:string,groupKey:string,ruleKey:string|null,rawPoints:string,
  effectivePoints:string,state:Contribution["state"]="included",reasonCodes:string[]=[]):Contribution=>({
  contributionId,category,sectionKey,groupKey,ruleKey,rawPoints,effectivePoints,state,source:"non_activity",
  sourceLabel:ruleKey??groupKey,adjustmentPoints:null,reasonCodes,
});
const fixtures=[
  source("gpa",1,"1.2","gpa",null,"0","0","confirmed_zero"),
  source("orientation",2,"2.1","2.1.compliance","2.1.compliance","15","0","included",[reason]),
  ...Array.from({length:6},(_,index)=>source("blood-"+index,4,"4.1","4.1.blood","4.1.blood","5","5")),
];
const category=(category:number,maximum:number,active:boolean): Summary["categories"][number] => {
  const values:Record<number,[string,string,string,string|null,string[]]> = {
    1:["0","0","1.2",null,[]],2:["15","0","2.1","2.1.compliance",[reason]],
    4:["30","25","4.1","4.1.blood",["category_limit"]],
  };
  const row=active ? values[category] : undefined;
  if (!row) return {category,maximum,rawPoints:null,effectivePoints:null,reasonCodes:[],sections:[]};
  const [rawPoints,effectivePoints,sectionKey,ruleKey,reasonCodes]=row;
  const effect=category===4?rawPoints:effectivePoints;
  return { category,maximum,rawPoints,effectivePoints,reasonCodes,sections:[
    { sectionKey,rawPoints,effectivePoints:effect,reasonCodes,rules:ruleKey
      ? [{ruleKey,rawPoints,effectivePoints:effect,reasonCodes}] : [] },
  ] };
};
function read(detail:boolean,current=false):HttpResponseResolver {
  return withAuth(({request},{db,user})=>{
    if (!permissionsOf(db,user).includes("score.read_own")) return problem(403,"FORBIDDEN");
    const query=new URL(request.url).searchParams;
    const supported=current?[]:detail?["semesterId","category","sectionKey","ruleKey","page","limit"]:["semesterId"];
    if ([...query.keys()].some(key=>!supported.includes(key)||query.getAll(key).length!==1)) return problem(400,"VALIDATION_FAILED");
    const semesterId=current?"20261":query.get("semesterId"), categoryId=query.get("category"), section=query.get("sectionKey"), ruleKey=query.get("ruleKey");
    const page=Number(query.get("page")??"1"),limit=Number(query.get("limit")??"10");
    if (!semesterId||!/^\d+$/.test(semesterId)||categoryId&&!/^[1-6]$/.test(categoryId)||
      !Number.isSafeInteger(page)||page<1||!Number.isInteger(limit)||limit<1||limit>100) return problem(400,"VALIDATION_FAILED");
    if (!mockStudentSemesters.some(term=>term.semesterId===semesterId)) return problem(404,"NOT_FOUND");
    const active=user.id==="user-001"&&semesterId==="20261", held=user.id==="user-001"&&semesterId==="20262";
    const summary:Summary={ semesterId,policyKey:"hcmus-1028-2020-v1",interpretationRevision:"function7-v2.2",resultStage:"live",
      status:held?"integrity_exception":active?"available":"no_records",total:active?25:null,semesterCapExcess:active?0:null,
      minimum:0,maximum:100,provisionalTotal:null,confirmedZero:false,
      classificationStatus:active?"classified":held?"unavailable":"incomplete",classification:active?"poor":null,
      categories:[20,25,20,25,10,20].map((maximum,index)=>category(index+1,maximum,active)),
      reasonCodes:held?["conflicting_entitlement"]:[] };
    if (!detail) return ok(summary,200,headers);
    if (ruleKey&&!fixtures.some(item=>item.ruleKey===ruleKey)) return problem(404,"NOT_FOUND");
    const items=(active?fixtures:[]).filter(item=>(!categoryId||item.category===Number(categoryId))&&
      (!section||item.sectionKey===section)&&(!ruleKey||item.ruleKey===ruleKey));
    return ok({ semesterId,policyKey:summary.policyKey,interpretationRevision:summary.interpretationRevision,resultStage:summary.resultStage,status:summary.status,
      reasonCodes:summary.reasonCodes,items:items.slice((page-1)*limit,page*limit),
      pagination:{ page,limit,totalItems:items.length,totalPages:Math.ceil(items.length/limit) } },200,headers);
  },{requireRole:"student"});
}

const summaryPath=apiUrl("/training-scores/me/policy-summary"), detailPath=apiUrl("/training-scores/me/policy-contributions");
const currentPath=apiUrl("/training-scores/me/current-policy-summary");
export const function7OwnedPolicyScoreHandlers=[
  http.get(summaryPath,read(false)),http.get(detailPath,read(true)),http.get(currentPath,read(false,true)),
  http.all(summaryPath,()=>fail(405,"METHOD_NOT_ALLOWED","Use GET",undefined,{...headers,Allow:"GET"})),
  http.all(detailPath,()=>fail(405,"METHOD_NOT_ALLOWED","Use GET",undefined,{...headers,Allow:"GET"})),
  http.all(currentPath,()=>fail(405,"METHOD_NOT_ALLOWED","Use GET",undefined,{...headers,Allow:"GET"})),
];
