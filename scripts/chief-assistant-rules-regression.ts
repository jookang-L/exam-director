/**
 * 정·부감독 배치 규칙과 영양교사 규칙 회귀 검사.
 * - C9  영양교사: 지정 2일·2교시 부감독 또는 복도감독
 * - C11 정·부감독 연속 금지 (복도·자습은 앞뒤 교시 가능)
 * 실행: npm run test:pair
 */
import assert from "node:assert/strict";
import type { Assignment, DutySlot, Exam, Teacher } from "../lib/types";
import { createEmptyExam } from "../lib/types";
import { evaluateAll, type ConstraintContext } from "../lib/algorithm/constraints";
import { buildAssignmentIndexes, buildExamLookups } from "../lib/algorithm/constraintIndexes";
import { buildFixedAssignments } from "../lib/algorithm/fixed";
import { runSolver } from "../lib/algorithm/solver";
import {
  classifyManualAssignFit,
  evaluateForManualAssign,
} from "../lib/algorithm/manualAssignValidation";
import { planSlotSwap } from "../lib/algorithm/slotSwap";
import { checkC9ScheduleCompliance } from "../lib/validation/priorityRuleChecks";
import { evaluateRuleChecklist } from "../lib/validation/ruleChecklist";
import { runPreflight } from "../lib/validation/rules";
import { examSchema } from "../lib/io/examSchema";

const D1 = "2026-12-14";
const D2 = "2026-12-15";

const dutyId = (exam: Exam, name: string) => exam.dutyTypes.find((d) => d.name === name)!.id;
const slotOf = (exam: Exam, id: string) => exam.dutySlots.find((s) => s.id === id)!;
const teacherOf = (exam: Exam, id: string) => exam.teachers.find((t) => t.id === id)!;

function teacher(id: string, roleType: Teacher["roleType"] = "정교사"): Teacher {
  return { id, name: id, subject: "", roleType, previousFatigueScore: 0 };
}

/** 슬롯은 "id:날짜:교시:방:종류" — 종류는 chief / assistant / self / hall */
function smallExam(teachers: Teacher[], specs: string[]): Exam {
  const exam = createEmptyExam("chief-assistant-rules");
  const typeByKey: Record<string, string> = {
    chief: dutyId(exam, "정감독"),
    assistant: dutyId(exam, "부감독"),
    self: dutyId(exam, "자습감독"),
    hall: dutyId(exam, "복도감독"),
  };
  exam.teachers = teachers;
  const rooms = new Set<string>();
  exam.dutySlots = specs.map((spec) => {
    const [id, date, period, roomId, kind] = spec.split(":");
    rooms.add(roomId);
    return { id, date, period: Number(period), roomId, dutyTypeId: typeByKey[kind] } satisfies DutySlot;
  });
  exam.rooms = [...rooms].map((id) => ({ id, name: id }));
  return exam;
}

const assign = (teacherId: string, dutySlotId: string, fixed = false): Assignment => ({
  id: `a-${teacherId}-${dutySlotId}`,
  teacherId,
  dutySlotId,
  fixed,
});

function check(exam: Exam, assignments: Assignment[], slotId: string, teacherId: string) {
  const ctx: ConstraintContext = { exam, assignments };
  return evaluateAll(ctx, slotOf(exam, slotId), teacherOf(exam, teacherId));
}
const codes = (r: ReturnType<typeof check>) => r.reasons.map((x) => x.code);

// ── C9 영양교사: 2교시 부감독 또는 복도감독 ──────────────────────────────────────────
{
  const exam = smallExam(
    [teacher("NT", "영양교사"), teacher("T1")],
    [
      `h2:${D1}:2:hallway:hall`,
      `s2:${D1}:2:r1:self`,
      `c2:${D1}:2:r2:chief`,
      `a2:${D1}:2:r2:assistant`,
      `h3:${D1}:3:hallway:hall`,
    ],
  );
  assert.equal(check(exam, [], "h2", "NT").ok, true, "영양교사 2교시 복도감독 가능");
  assert.equal(check(exam, [], "a2", "NT").ok, true, "영양교사 2교시 부감독 가능");
  assert.deepEqual(codes(check(exam, [], "s2", "NT")), ["C9"], "영양교사 자습감독 불가");
  assert.deepEqual(codes(check(exam, [], "c2", "NT")), ["C9"], "영양교사 정감독 불가");
  assert.deepEqual(codes(check(exam, [], "h3", "NT")), ["C9"], "영양교사 3교시 복도감독 불가");

  // 고정 배정: 부감독 슬롯이 있으면 부감독 먼저
  const fixedWithAssistant = buildFixedAssignments(exam);
  assert.deepEqual(
    fixedWithAssistant.filter((a) => a.teacherId === "NT").map((a) => a.dutySlotId),
    ["a2"],
  );
  // 부감독 슬롯이 없으면 복도감독으로
  const hallOnly = { ...exam, dutySlots: exam.dutySlots.filter((s) => s.id !== "a2") };
  const fixedHall = buildFixedAssignments(hallOnly);
  assert.deepEqual(fixedHall.filter((a) => a.teacherId === "NT").map((a) => a.dutySlotId), ["h2"]);
  assert.deepEqual(checkC9ScheduleCompliance(hallOnly, fixedHall), [], "복도감독 배정도 C9 일정 충족");
  // 2교시에 둘 다 없으면 미배정으로 보고
  const none = { ...exam, dutySlots: exam.dutySlots.filter((s) => s.id !== "a2" && s.id !== "h2") };
  assert.equal(checkC9ScheduleCompliance(none, buildFixedAssignments(none)).length, 1);
  assert.ok(runPreflight(none).some((i) => i.ruleId === "nutrition.no-slot"));
}

// ── C11 정·부감독 연속 금지 ─────────────────────────────────────────────────────────
{
  const exam = smallExam(
    [teacher("T1"), teacher("T2")],
    [
      `c1:${D1}:1:r1:chief`,
      `c2:${D1}:2:r1:chief`,
      `a3:${D1}:3:r1:assistant`,
      `h3:${D1}:3:hallway:hall`,
      `s3:${D1}:3:r2:self`,
      `c4:${D1}:4:r1:chief`,
      `c3d2:${D2}:3:r1:chief`,
      `h2:${D1}:2:hallway:hall`,
    ],
  );
  const chief2 = [assign("T1", "c2")];
  assert.deepEqual(codes(check(exam, chief2, "a3", "T1")), ["C11"], "2교시 정 → 3교시 부 불가");
  assert.deepEqual(codes(check(exam, chief2, "c1", "T1")), ["C11"], "2교시 정 → 1교시 정 불가 (앞 교시도)");
  assert.equal(check(exam, chief2, "h3", "T1").ok, true, "2교시 정 → 3교시 복도 가능");
  assert.equal(check(exam, chief2, "s3", "T1").ok, true, "2교시 정 → 3교시 자습 가능");
  assert.equal(check(exam, chief2, "c4", "T1").ok, true, "2교시 정 → 4교시 정 가능 (연속 아님)");
  assert.equal(check(exam, chief2, "c3d2", "T1").ok, true, "다른 날은 무관");
  assert.equal(check(exam, chief2, "a3", "T2").ok, true, "다른 교사는 무관");
  const hall2 = [assign("T1", "h2")];
  assert.equal(check(exam, hall2, "a3", "T1").ok, true, "2교시 복도 → 3교시 부 가능");
  assert.equal(check(exam, hall2, "c1", "T1").ok, true, "1교시 정 → 2교시 복도 가능");
  assert.match(check(exam, chief2, "a3", "T1").reasons[0].message, /2교시에 정감독/);

  // 자동 배정: 1~3교시 정감독 한 칸씩, 교사 2명 → 1·3교시를 한 사람이, 2교시를 다른 사람이 맡는다.
  const chain = smallExam(
    [teacher("A"), teacher("B")],
    [`p1:${D1}:1:r1:chief`, `p2:${D1}:2:r1:chief`, `p3:${D1}:3:r1:chief`],
  );
  const solved = runSolver(chain, { seed: 1 });
  assert.equal(solved.unassigned.length, 0);
  assert.equal(solved.validationErrors.length, 0);
  const holder = (id: string) => solved.assignments.find((a) => a.dutySlotId === id)!.teacherId;
  assert.notEqual(holder("p1"), holder("p2"));
  assert.notEqual(holder("p2"), holder("p3"));
  // 색인 경로와 배정 목록 경로가 같은 답을 낸다 — 같은 교시에 두 칸이 잡힌 잘못된 상태(정 + 복도, 복도를 나중에 색인)여도.
  const doubled = [assign("T1", "c2"), assign("T1", "h2")];
  const lookups = buildExamLookups(exam);
  const indexes = buildAssignmentIndexes(doubled, lookups, exam);
  const indexed = evaluateAll({ exam, assignments: doubled, lookups, indexes }, slotOf(exam, "a3"), teacherOf(exam, "T1"));
  assert.ok(codes(indexed).includes("C11"), "색인 경로도 2교시 정감독을 본다");
  assert.ok(codes(check(exam, doubled, "a3", "T1")).includes("C11"));

  // 교사가 1명이면 2교시는 비운다.
  const lonely = { ...chain, teachers: [teacher("A")] };
  const lonelySolved = runSolver(lonely, { seed: 1 });
  assert.deepEqual(lonelySolved.unassigned.map((s) => s.id), ["p2"]);
  assert.equal(lonelySolved.validationErrors.length, 0);
}

// ── 수동 수정: C11은 확인 후 예외로 허용 ───────────────────────────────────────────
{
  const exam = smallExam(
    [teacher("T1"), teacher("T2")],
    [`c2:${D1}:2:r1:chief`, `a2:${D1}:2:r1:assistant`, `c3:${D1}:3:r1:chief`],
  );
  const c11 = evaluateForManualAssign({ exam, assignments: [assign("T1", "c2")] }, slotOf(exam, "c3"), teacherOf(exam, "T1"));
  assert.equal(c11.allowed, true);
  assert.equal(c11.needsChiefAssistantConfirm, true);
  assert.deepEqual(c11.chiefAssistant.map((r) => r.code), ["C11"]);
  assert.equal(c11.blocking.length, 0);
  assert.equal(
    classifyManualAssignFit({ exam, assignments: [assign("T1", "c2")] }, slotOf(exam, "c3"), teacherOf(exam, "T1")),
    "warning",
  );

  // 같은 고사실 정·부를 서로 바꿔도 연속 여부는 그대로라 예외가 생기지 않는다.
  const pair = { ...exam, assignments: [assign("T1", "c2"), assign("T2", "a2")] };
  const swap = planSlotSwap(pair, "c2", "a2");
  assert.equal(swap.ok, true);
  assert.deepEqual(swap.ok ? swap.exceptionMessages : null, []);

  // 최종 점검표: 위반이 C11 항목에 잡힌다. 남녀 혼성(C12) 항목은 없다.
  const bad = { ...exam, assignments: [assign("T1", "c2"), assign("T2", "a2"), assign("T1", "c3")] };
  const checklist = evaluateRuleChecklist(bad, bad.assignments);
  const item = (code: string) => checklist.find((i) => i.code === code);
  assert.equal(item("C11")!.passed, false);
  assert.equal(item("C11")!.required, true);
  assert.equal(item("C12"), undefined, "남녀 혼성 규칙은 없앴다");
}

// ── 성별 칸 삭제: 같은 고사실 정·부가 같은 성별이어도 막지 않고, 예전 JSON(성별 포함)도 그대로 열린다 ──
{
  const exam = smallExam(
    [teacher("T1"), teacher("T2")],
    [`c:${D1}:2:r1:chief`, `a:${D1}:2:r1:assistant`],
  );
  const legacy = JSON.parse(JSON.stringify(exam));
  legacy.teachers[0].gender = "남";
  legacy.teachers[1].gender = "남";
  const parsed = examSchema.parse(legacy);
  assert.equal("gender" in parsed.teachers[0], false, "예전 백업의 성별 값은 읽을 때 버린다");
  const solved = runSolver(parsed as unknown as Exam, { seed: 1 });
  assert.equal(solved.unassigned.length, 0);
  assert.equal(solved.validationErrors.length, 0);
  assert.equal(runPreflight(exam).some((i) => i.ruleId === "teacher.gender-missing"), false);
}

console.log("chief-assistant rules regression: ok");
