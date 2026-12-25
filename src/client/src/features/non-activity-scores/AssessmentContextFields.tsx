"use client";

import { FormField } from "@/components/ui/FormField";
import { Select } from "@/components/ui/Select";
import type { components } from "@/types/openapi.gen";

export type AssessmentFacts = components["schemas"]["AssessmentFacts"];
export const assessmentCopy = {
  en:{ title:"Scoring assessment context", load:"Load assessment context", empty:"No verified assessment context", protected:"Institutional context is protected",
    discipline:"Discipline", disability:"Disability", suspended:"Suspension", expelled:"Expulsion", status:"Assessment status", choose:"Select",
    yes:"Yes",no:"No",none:"None",reprimand:"Reprimand",warning:"Warning",ordinary:"Ordinary",leave:"Temporary leave",
    noCourses:"Within training period with no registered courses",graduation:"Program completed, awaiting graduation eligibility",review:"Requires review" },
  vi:{ title:"Bối cảnh xét điểm rèn luyện", load:"Tải bối cảnh xét điểm", empty:"Chưa có bối cảnh đã xác minh", protected:"Bối cảnh chính thức được bảo vệ",
    discipline:"Kỷ luật", disability:"Khuyết tật", suspended:"Đình chỉ", expelled:"Buộc thôi học", status:"Trạng thái xét điểm", choose:"Chọn",
    yes:"Có",no:"Không",none:"Không có",reprimand:"Khiển trách",warning:"Cảnh cáo",ordinary:"Thông thường",leave:"Tạm nghỉ học",
    noCourses:"Trong thời gian đào tạo nhưng không đăng ký học phần",graduation:"Đã hoàn thành chương trình, chờ xét tốt nghiệp",review:"Cần xem xét" },
};

export function completeAssessment(facts:Partial<AssessmentFacts>):facts is AssessmentFacts {
  return facts.discipline !== undefined && facts.disability !== undefined && facts.suspended !== undefined &&
    facts.expelled !== undefined && facts.handbookStatus !== undefined;
}

export function AssessmentContextFields({ facts, change, locale }: {
  facts:Partial<AssessmentFacts>; change:(facts:Partial<AssessmentFacts>)=>void; locale:"en"|"vi";
}) {
  const m=assessmentCopy[locale];
  const choose={value:"",label:m.choose};
  return <div className="grid gap-3 sm:grid-cols-2">
    <FormField label={m.discipline} hideRequirementBadge><Select value={facts.discipline ?? ""} options={[choose,
      {value:"none",label:m.none},{value:"reprimand",label:m.reprimand},{value:"warning",label:m.warning}]}
      onChange={event=>change({...facts,discipline:(event.target.value || undefined) as AssessmentFacts["discipline"]|undefined})} /></FormField>
    {(["disability","suspended","expelled"] as const).map(field=><FormField key={field} label={m[field]} hideRequirementBadge>
      <Select value={facts[field] === undefined ? "" : String(facts[field])}
        options={[choose,{value:"true",label:m.yes},{value:"false",label:m.no}]}
        onChange={event=>change({...facts,[field]:event.target.value ? event.target.value==="true" : undefined})} />
    </FormField>)}
    <FormField label={m.status} hideRequirementBadge><Select value={facts.handbookStatus === null ? "ordinary" : facts.handbookStatus ?? ""}
      options={[choose,{value:"ordinary",label:m.ordinary},{value:"temporary_leave",label:m.leave},
        {value:"within_training_period_no_registered_courses",label:m.noCourses},
        {value:"completed_program_awaiting_graduation_eligibility",label:m.graduation},{value:"requires_review",label:m.review}]}
      onChange={event=>change({...facts,handbookStatus:event.target.value==="ordinary" ? null :
        (event.target.value || undefined) as AssessmentFacts["handbookStatus"]|undefined})} />
    </FormField>
  </div>;
}
