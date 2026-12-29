import { fireEvent,render,screen,within } from "@testing-library/react";
import { expect,it,vi } from "vitest";
import { CriterionSelect } from "./CriterionSelect";
import { criterionOption, criterionText } from "../participation-shared/criterion-options";
import { useState } from "react";

const display=(en:string,vi:string)=>({en:{label:en,description:null},vi:{label:vi,description:null}});
const meta={criterionCode:"3.1",categoryDisplay:display("Community activities","Hoạt động xã hội"),criterionDisplay:display("Competitions","Cuộc thi")};
const choices=(locale:"en"|"vi")=>[
 {value:"",label:locale==="en"?"Choose":"Vui lòng chọn"},
 criterionOption(locale,"3.1.first-prize",{...meta,display:display("First prize","Giải nhất")},undefined,"3.1.first-prize"),
 criterionOption(locale,"3.1.second-prize",{...meta,display:display("Second prize","Giải nhì")},undefined,"3.1.second-prize"),
 criterionOption(locale,"1.9.single",{criterionCode:"1.9",categoryDisplay:display("Learning","Học tập"),criterionDisplay:display("Academic activities","Hoạt động học thuật"),display:display("Seminar","Hội thảo")},undefined,"1.9.single"),
];
it("selects singleton sections directly, expands multi-rule sections, and reopens the exact selected path",()=>{
 const choose=vi.fn();
 function View({locale}:{locale:"vi"|"en"}) {const [value,set]=useState("");return <CriterionSelect aria-label="Criterion" options={choices(locale)} value={value} onValueChange={v=>{choose(v);set(v)}}/>}
 const view=render(<View locale="vi"/>);
 const trigger=screen.getByRole("button",{name:"Criterion"});
 fireEvent.click(trigger);
 expect(screen.queryByText("1.9 – Hội thảo")).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"Tiêu chí 1 – Học tập"}));
 const singleton=screen.getByRole("button",{name:"1.9 – Hội thảo"});
 expect(singleton).toBeVisible();
 expect(singleton).not.toHaveAttribute("aria-expanded");
 expect(screen.queryByRole("button",{name:"1.9 – Hoạt động học thuật"})).toBeNull();
 expect(choose).not.toHaveBeenCalled();
 fireEvent.click(singleton);
 expect(choose).toHaveBeenCalledWith("1.9.single");
 expect(trigger).toHaveTextContent("1.9 – Hội thảo");
 expect(trigger).toHaveAttribute("aria-expanded","false");
 fireEvent.click(trigger);
 expect(screen.getByRole("button",{name:"1.9 – Hội thảo"})).toHaveAttribute("aria-pressed","true");
 fireEvent.click(screen.getByRole("button",{name:"Tiêu chí 3 – Hoạt động xã hội"}));
 fireEvent.click(screen.getByRole("button",{name:"3.1 – Cuộc thi"}));
 fireEvent.click(screen.getByRole("button",{name:"3.1 – Giải nhì"}));
 expect(choose).toHaveBeenCalledWith("3.1.second-prize");
 expect(trigger).toHaveTextContent("3.1 – Giải nhì");
 expect(trigger).toHaveFocus();
 view.rerender(<View locale="en"/>);
 expect(trigger).toHaveTextContent("3.1 – Second prize");
 fireEvent.click(trigger);
 expect(screen.getByRole("button",{name:"Criterion 3 – Community activities"})).toHaveAttribute("aria-expanded","true");
 expect(screen.getByRole("button",{name:"3.1 – Competitions"})).toHaveAttribute("aria-expanded","true");
 expect(within(screen.getByRole("group",{name:"3.1 – Competitions"})).getByRole("button",{name:"3.1 – Second prize"})).toHaveAttribute("aria-pressed","true");
 fireEvent.keyDown(trigger,{key:"Escape"});expect(trigger).toHaveAttribute("aria-expanded","false");
 expect(trigger).toHaveFocus();
 expect(screen.queryByText("3.1.second-prize")).toBeNull();
});
it("does not invent a translation or show a raw technical key when metadata is missing",()=>{
 expect(criterionText("vi",undefined,"3.1.first-prize","3.1.first-prize")).toBe("Chưa có tên cấu hình");
 expect(criterionText("vi",undefined,"Legacy achievement","rule-key")).toContain("chưa có bản dịch");
});

it("keeps multiple choices open, toggles and restores expanded paths",()=>{
 function Filters(){
  const [selected,setSelected]=useState<string[]>([]);
  return <CriterionSelect aria-label="Base" value={selected} placeholder="All" options={choices("en").slice(1)}
   onValueChange={id=>setSelected(list=>list.includes(id)?list.filter(item=>item!==id):[...list,id])}/>;
 }
 const view=render(<Filters/>);
 const trigger=screen.getByRole("button",{name:"Base"});
 fireEvent.click(trigger);
 const branches=()=>Array.from(view.container.querySelectorAll('[data-criterion-branch]'));
 const leaves=()=>Array.from(view.container.querySelectorAll('[data-criterion-value]'));
 fireEvent.click(branches()[0]!);
 fireEvent.click(leaves()[0]!);
 fireEvent.click(branches()[1]!);
 fireEvent.click(branches()[2]!);
 fireEvent.click(leaves()[1]!);
 expect(view.container.querySelectorAll('[aria-pressed=true]')).toHaveLength(2);
 fireEvent.keyDown(trigger,{key:"Escape"});
 fireEvent.click(trigger);
 expect(view.container.querySelectorAll('[aria-pressed=true]')).toHaveLength(2);
 fireEvent.click(leaves()[0]!);
 fireEvent.click(leaves()[1]!);
 expect(trigger).toHaveTextContent("All");
 view.unmount();
});
