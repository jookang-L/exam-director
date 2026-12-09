import assert from "node:assert/strict";
import { createEmptyExam, type DutyDemandFillMode, type Exam, type Grade } from "../lib/types";
import { generateAutoDutyDemands, syncDutyDemandsFromSchedule } from "../lib/generateDutyDemands";
import { classNumberFromSpecialName } from "../lib/roomClassMap";

// STEP 3 감독 수요 자동 채우기: 복도감독 X / O / AI감독심화버전의 복도감독 위치를 확인한다.

const sp = (grade: Grade, name: string): number => {
  const n = classNumberFromSpecialName(grade, name);
  assert.ok(n !== undefined, `${grade}학년 특별실 ${name} 없음`);
  return n;
};
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const ALL_1 = range(1, 13);
const ALL_2 = range(1, 15);

const D_TUE = "2026-12-15";
const D_WED = "2026-12-16";
const D_THU = "2026-12-17";
const D_FRI = "2026-12-18";

function buildExam(mode: DutyDemandFillMode): Exam {
  const exam = createEmptyExam("복도감독 회귀");
  exam.dutyDemandFillMode = mode;
  exam.gradeSchedule = [
    { grade: 1, startDate: D_TUE, endDate: D_FRI },
    { grade: 2, startDate: "2026-12-14", endDate: D_FRI },
    { grade: 3, startDate: "", endDate: "" },
  ];
  let n = 0;
  const slot = (date: string, period: number, grade: Grade, classes: number[]) =>
    exam.examSlots.push({ id: `e${n++}`, date, period, grade, subject: "과목", classes });

  // 화 3교시: 1학년 전체 + 2학년 전체
  slot(D_TUE, 3, 1, ALL_1);
  slot(D_TUE, 3, 2, ALL_2);
  // 화 2교시: 2학년 2층과학실A + 4층정보실만 (1학년 시험 없음)
  slot(D_TUE, 2, 2, [sp(2, "2층과학실A"), sp(2, "4층정보실")]);
  // 수 2교시: 1학년 전체 + 2학년 4층음악실B
  slot(D_WED, 2, 1, ALL_1);
  slot(D_WED, 2, 2, [sp(2, "4층음악실B")]);
  // 수 1교시: 2학년 2층과학실B, 1학년 1~3반 (일반 반 1교시는 정·부 없음)
  slot(D_WED, 1, 2, [sp(2, "2층과학실B")]);
  slot(D_WED, 1, 1, [1, 2, 3]);
  // 목 4교시: 2학년 4~9반 + 기술실(표에 없음)
  slot(D_THU, 4, 2, [...range(4, 9), sp(2, "기술실")]);
  // 금 2교시: 2학년 1~3반만 / 금 3교시: 1학년 1~6반만
  slot(D_FRI, 2, 2, [1, 2, 3]);
  slot(D_FRI, 3, 1, range(1, 6));
  return exam;
}

const typeName = (exam: Exam, id: string) => exam.dutyTypes.find((d) => d.id === id)?.name ?? id;

function roomsOf(exam: Exam, dutyName: string, date: string, period: number, prefix = ""): string[] {
  return generateAutoDutyDemands(exam)
    .filter(
      (d) =>
        d.date === date &&
        d.period === period &&
        typeName(exam, d.dutyTypeId) === dutyName &&
        d.roomId.startsWith(prefix),
    )
    .map((d) => d.roomId)
    .sort();
}
const hall = (exam: Exam, date: string, period: number, prefix = "") =>
  roomsOf(exam, "복도감독", date, period, prefix);
const sorted = (xs: string[]) => [...xs].sort();

// ── AI감독심화버전 ───────────────────────────────────────────
const ai = buildExam("aiAdvanced");

// 화 3교시: 1학년 1-3→2, 4-9→6, 10-13→11 / 2학년 1-3→2, 4-9→6, 10-15→12. 자습 교시 복도(5곳)는 시험반이 전부라 없다.
assert.deepEqual(hall(ai, D_TUE, 3), sorted(["r1-2", "r1-6", "r1-11", "r2-2", "r2-6", "r2-12"]));
assert.equal(roomsOf(ai, "정감독", D_TUE, 3).length, 28);

// 화 2교시: 2층과학실A·4층정보실 → 과학실A, 4층정보실(1학년 시험 없음). 시험 없는 일반 반은 복도감독 O와 같은 5곳.
assert.deepEqual(
  hall(ai, D_TUE, 2),
  sorted(["r2-2층과학실A", "r2-4층정보실", "r2-2", "r2-5", "r2-7", "r2-11", "r2-13"]),
);
assert.deepEqual(hall(ai, D_TUE, 2, "r1-"), []);

// 수 2교시: 1학년 시험이 있으면 4층 시험은 1-11 복도감독이 함께 맡는다 (4층정보실 복도 없음)
assert.deepEqual(
  hall(ai, D_WED, 2),
  sorted(["r1-2", "r1-6", "r1-11", "r2-2", "r2-5", "r2-7", "r2-11", "r2-13"]),
);
assert.ok(!hall(ai, D_WED, 2).includes("r2-4층정보실"));

// 수 1교시: 특별실만 정·부가 있어 2층과학실B → 과학실A 복도. 일반 반(1-1~1-3)은 정·부 없음 → 복도 없음.
assert.deepEqual(roomsOf(ai, "정감독", D_WED, 1), ["r2-2층과학실B"]);
assert.deepEqual(hall(ai, D_WED, 1), ["r2-2층과학실A"]);
assert.equal(roomsOf(ai, "자습감독", D_WED, 1, "r1-").length, 13);
assert.equal(roomsOf(ai, "자습감독", D_WED, 1, "r2-").length, 15);

// 목 4교시: 4~9반 → 6반. 기술실은 표에 없어 복도 없음.
assert.deepEqual(hall(ai, D_THU, 4), ["r2-6"]);
assert.equal(roomsOf(ai, "정감독", D_THU, 4).length, 7);

// 목 3교시: 1학년 시험이 없는 자습 교시 → 복도감독 O와 같은 5곳
assert.deepEqual(hall(ai, D_THU, 3, "r1-"), sorted(["r1-2", "r1-5", "r1-7", "r1-11", "r1-13"]));

// 금 2교시: 2학년 1~3반만 시험 → 2반 복도만 (일반 반 시험이 섞여 있어 5곳 복도는 없음, 나머지 반은 자습)
assert.deepEqual(hall(ai, D_FRI, 2), ["r2-2"]);
assert.equal(roomsOf(ai, "자습감독", D_FRI, 2, "r2-").length, 12);

// 금 3교시: 1학년 1~6반 시험 → 2·6반 복도 + 시험 없는 반(7~13)을 맡은 7·11·13반 복도
assert.deepEqual(hall(ai, D_FRI, 3, "r1-"), sorted(["r1-2", "r1-6", "r1-7", "r1-11", "r1-13"]));

// 3학년 시험반은 표에 없어 복도감독이 없다
const ai3 = buildExam("aiAdvanced");
ai3.gradeSchedule = ai3.gradeSchedule.map((g) => (g.grade === 3 ? { ...g, startDate: D_THU, endDate: D_THU } : g));
ai3.examSlots.push({ id: "e3", date: D_THU, period: 4, grade: 3, subject: "과목", classes: [1, 2, 3, sp(3, "영어실")] });
assert.deepEqual(hall(ai3, D_THU, 4, "r3-"), []);

// ── 복도감독 O: 기존 규칙 그대로 ─────────────────────────────
const o = buildExam("withHall");
assert.deepEqual(hall(o, D_TUE, 3, "r1-"), sorted(["r1-2", "r1-5", "r1-7", "r1-11", "r1-13"]));
assert.deepEqual(hall(o, D_TUE, 3, "r2-"), []); // 2학년 일반 반 시험이라 복도 없음
assert.deepEqual(hall(o, D_TUE, 2, "r2-"), sorted(["r2-2", "r2-5", "r2-7", "r2-11", "r2-13"]));
assert.deepEqual(hall(o, D_THU, 4), []);
assert.deepEqual(roomsOf(o, "정감독", D_WED, 1), ["r2-2층과학실B"]);

// ── 복도감독 X: 복도감독 없음 ────────────────────────────────
const x = buildExam("noHall");
for (const [d, p] of [[D_TUE, 3], [D_TUE, 2], [D_WED, 2], [D_THU, 4], [D_FRI, 3]] as const) {
  assert.deepEqual(hall(x, d, p), []);
}

// ── 버전을 바꾸면 심화버전이 만든 복도감독이 남지 않고, 강당 같은 수동 복도감독은 유지 ──
const hallTypeId = ai.dutyTypes.find((d) => d.name === "복도감독")!.id;
const manual = { id: "manual-hall", date: D_TUE, period: 3, roomId: "rH", dutyTypeId: hallTypeId, count: 1 };
const withAi: Exam = { ...ai, dutyDemands: [...syncDutyDemandsFromSchedule(ai), manual] };
const switched: Exam = { ...withAi, dutyDemandFillMode: "withHall" };
const afterSwitch = syncDutyDemandsFromSchedule(switched).filter((d) => d.dutyTypeId === hallTypeId);
const stray = ["r1-6", "r2-6", "r2-12", "r2-2층과학실A", "r2-4층정보실"];
for (const roomId of stray) {
  assert.ok(!afterSwitch.some((d) => d.roomId === roomId), `${roomId} 복도감독이 남아 있음`);
}
assert.ok(afterSwitch.some((d) => d.id === "manual-hall"), "수동 복도감독(강당)이 사라짐");

console.log("hall-duty-regression: OK");
