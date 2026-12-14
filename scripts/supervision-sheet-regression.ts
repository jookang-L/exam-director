import assert from "node:assert/strict";
import { createEmptyExam, type Exam } from "../lib/types";
import {
  buildSubjectSupervisionSheetWorkbooksByDay,
  buildSupervisionSheetWorkbook,
  buildSupervisionSheetWorkbooksByDay,
  SUBJECT_SHEET_OPTIONS,
} from "../lib/io/supervisionSheetExcel";

// 작은 가상 시험으로 「감독표 양식」 엑셀의 서식 규칙을 확인한다.
const DATE = "2026-10-12"; // 월요일
const exam: Exam = createEmptyExam("회귀시험");
exam.gradeSchedule = [
  { grade: 1, startDate: "2026-10-14", endDate: "2026-10-16" }, // 10.12는 1학년 수업일
  { grade: 2, startDate: "2026-10-12", endDate: "2026-10-16" },
  { grade: 3, startDate: "2026-10-12", endDate: "2026-10-16" },
];
exam.periodTimes = [
  { period: 1, start: "08:40", end: "09:30" },
  { period: 2, start: "09:45", end: "10:35" },
  { period: 3, start: "10:50", end: "11:40" },
  { period: 4, start: "11:55", end: "12:45" },
];

const teacher = (id: string) => ({ id, name: id, subject: "", roleType: "정교사" as const, previousFatigueScore: 0 });
exam.teachers = ["가", "나", "다", "라", "마", "바", "사"].map(teacher);
const typeId = (name: string) => exam.dutyTypes.find((d) => d.name === name)!.id;

let n = 0;
const slot = (period: number, roomId: string, duty: string, teacherId: string) => {
  const id = `s${n++}`;
  exam.dutySlots.push({ id, date: DATE, period, roomId, dutyTypeId: typeId(duty) });
  exam.assignments.push({ id: `a${id}`, teacherId, dutySlotId: id, fixed: false });
};
for (let c = 1; c <= 15; c++) slot(1, `r2-${c}`, "자습감독", "가"); // 2학년 1교시 자습 (1~15반)
for (let c = 1; c <= 13; c++) slot(1, `r3-${c}`, "자습감독", "나"); // 3학년 1교시 자습 (1~13반)
slot(2, "r2-5", "복도감독", "라"); // 2학년 복도 (묶음 4·5·6)
slot(2, "r3-6", "복도감독", "사"); // 3학년 복도 (묶음 5·6·7)
slot(2, "r3-2층음악실A", "정감독", "마"); // 3학년 특별실 정/부
slot(2, "r3-2층음악실A", "부감독", "바");
exam.examSlots = [
  { id: "e1", date: DATE, period: 2, grade: 3, subject: "동아시아사", classes: [14], isMinority: true },
];

const { workbook, warnings } = buildSupervisionSheetWorkbook(exam);
assert.deepEqual(warnings, [], "경고 없음");
assert.deepEqual(workbook.worksheets.map((w) => w.name), ["10.12"]);
const ws = workbook.worksheets[0];

// 학년·열 위치
const gradeStart = (g: number) => {
  for (let c = 3; c <= ws.columnCount; c++) if (ws.getCell(2, c).value === `${g}학년`) return c;
  throw new Error(`${g}학년 열 없음`);
};
const g1 = gradeStart(1);
const g2 = gradeStart(2);
const g3 = gradeStart(3);
const col = (g: number, label: string | number) => {
  for (let c = gradeStart(g); c <= ws.columnCount; c++) if (String(ws.getCell(3, c).value) === String(label)) return c;
  throw new Error(`${g}학년 ${label} 열 없음`);
};
const mergeOf = (r: number, c: number) => {
  const merges = (ws.model as unknown as { merges: string[] }).merges;
  const addr = ws.getCell(r, c).master.address;
  return merges.find((m) => m.startsWith(`${addr}:`));
};
const addr = (r: number, c: number) => ws.getCell(r, c).address;

// 1) 열 너비·행 높이
assert.equal(ws.getColumn(1).width, 15.5);
assert.equal(ws.getColumn(2).width, 3.25);
assert.equal(ws.getColumn(g2).width, 3.25);
assert.equal(ws.getRow(4).height, 20.1, "과목 줄 높이 통일");
assert.equal(ws.getRow(5).height, 100, "감독명 줄 높이 고정");
assert.equal(ws.getRow(7).height, 20.1);

// 2) 색·테두리 종류는 정해진 것만 쓴다
const PASTELS = ["FFFFF2CC", "FFDDEBF7", "FFE2EFDA", "FFFCE4D6", "FFE4DFEC", "FFFBE5EE"];
const NAVY = "FF1F3864"; // 교과목
const GREEN = "FF375623"; // 자습·복도
const fillOf = (r: number, c: number) => {
  const f = ws.getCell(r, c).fill as { type?: string; pattern?: string; fgColor?: { argb?: string } } | undefined;
  return f && f.type === "pattern" && f.pattern === "solid" ? f.fgColor?.argb : undefined;
};
const borderStyles = new Set<string>();
const fills = new Set<string>();
ws.eachRow({ includeEmpty: true }, (row) => {
  row.eachCell({ includeEmpty: true }, (cell) => {
    const color = fillOf(cell.row as unknown as number, cell.col as unknown as number);
    if (color) fills.add(color);
    for (const side of ["top", "left", "bottom", "right"] as const) {
      const s = cell.border?.[side]?.style;
      if (s) borderStyles.add(s);
    }
  });
});
assert.deepEqual([...borderStyles].sort(), ["dotted", "medium", "thick", "thin"]);
for (const f of fills) assert.ok([...PASTELS, NAVY, GREEN].includes(f), `정해진 색만 사용: ${f}`);

// 3) 수업/자습 라벨 — 1학년은 수업(통합교육실까지 병합), 2학년 자습, 2·3학년 통합교육실은 자습 없음
const r1 = 4; // 1교시 과목 줄
assert.equal(ws.getCell(r1, g1).value, "수업");
assert.equal(mergeOf(r1, g1), `${addr(r1, g1)}:${addr(r1, g2 - 1)}`, "수업은 통합교육실 열까지 병합");
assert.equal(ws.getCell(r1, g2).value, "자습");
assert.equal(mergeOf(r1, g2), `${addr(r1, g2)}:${addr(r1, col(2, 15))}`, "2학년 자습은 1~15반");
const integrated2 = col(2, "2층통합교육실");
const integrated3 = col(3, "1층통합교육실");
assert.ok(!ws.getCell(r1, integrated2).value, "2학년 통합교육실 자습 없음");
assert.ok(!ws.getCell(r1, integrated3).value, "3학년 통합교육실 자습 없음");

// 4) 복도감독 — 과목 줄 「복도」와 이름 칸이 같은 묶음(2학년 4·5·6반)으로 병합
const r2 = 8; // 2교시 정 줄
const hallFrom = col(2, 4);
const hallTo = col(2, 6);
assert.equal(ws.getCell(7, hallFrom).value, "복도");
assert.equal(mergeOf(7, hallFrom), `${addr(7, hallFrom)}:${addr(7, hallTo)}`);
assert.equal(ws.getCell(r2, hallFrom).value, "라", "이름은 묶음 첫 칸(병합 마스터)에 있다");
assert.equal(mergeOf(r2, hallFrom), `${addr(r2, hallFrom)}:${addr(r2 + 1, hallTo)}`, "이름 칸은 정~부 2줄 × 묶음 폭");
// 3학년 묶음 5·6·7반 (이름은 6반 소속이지만 묶음 전체에 표시)
assert.equal(ws.getCell(r2, col(3, 5)).value, "사");
assert.equal(mergeOf(7, col(3, 5)), `${addr(7, col(3, 5))}:${addr(7, col(3, 7))}`);

// 5) 특별실 정/부 — 두 칸 사이 점선, 왼쪽 정/부 라벨 칸까지 이어짐
const special = col(3, "2층음악실A");
assert.equal(ws.getCell(r2, special).value, "마");
assert.equal(ws.getCell(r2 + 1, special).value, "바");
assert.equal(ws.getCell(r2, special).border?.bottom?.style, "dotted");
assert.equal(ws.getCell(r2 + 1, special).border?.top?.style, "dotted");
assert.equal(ws.getCell(r2, 2).value, "정");
assert.equal(ws.getCell(r2 + 1, 2).value, "부");
assert.equal(ws.getCell(r2, 2).border?.bottom?.style, "dotted");
assert.equal(ws.getCell(5, 2).value, "정", "정/부가 없는 1교시는 「정」 한 칸으로 병합");
assert.equal(ws.getCell(r2, special).alignment?.textRotation, "vertical", "이름은 세로쓰기");
assert.equal(ws.getCell(7, special).value, null, "교과명은 비워 두어 직접 입력");

// 6) 제목·교시 칸·감독 횟수 조회
assert.equal(ws.getCell(1, 1).value, "회귀시험 감독시간표(10.12. 월요일)");
assert.equal(ws.getCell(4, 1).value, "1교시\n8:40~9:30");
const lookup = ws.getCell(6, ws.columnCount).value as { formula?: string } | null;
assert.ok(lookup?.formula?.includes("COUNTIF($C$2:"), "감독 횟수 조회 수식");

// 6-1) 열별 음영 — 학년 안에서 흰색 | 색 | 흰색 | 색, 머리글·이름 칸이 같은 색 (과목 줄은 제외)
assert.equal(fillOf(3, col(2, 1)), undefined, "2학년 1반 열은 흰색");
assert.equal(fillOf(3, col(2, 2)), PASTELS[0], "2학년 2반 열은 노랑");
assert.equal(fillOf(3, col(2, 3)), undefined);
assert.equal(fillOf(3, col(2, 4)), PASTELS[1]);
assert.equal(fillOf(5, col(2, 2)), PASTELS[0], "이름 칸(자습)도 같은 색");
assert.equal(fillOf(6, col(2, 2)), PASTELS[0], "병합된 아래 칸도 같은 색");
assert.equal(fillOf(3, col(3, 2)), PASTELS[0], "3학년은 다시 흰색부터 시작");
assert.equal(fillOf(3, g1 + 1), PASTELS[0], "1학년 2반 열도 노랑");
// 3학년 특별실 첫 열은 학년 안 14번째 열(색 칠하는 차례) — 색 순서가 한 바퀴(6색) 돌아 처음 색으로 돌아간다
assert.equal(fillOf(8, special), PASTELS[0], "특별실 열도 같은 규칙");
assert.equal(fillOf(3, special), PASTELS[0]);
assert.equal(fillOf(8, col(2, 5)), undefined, "복도 묶음 이름 칸(병합)은 열 색 없음");
assert.equal(fillOf(r1 + 3 /* 2교시 과목 줄 */, col(2, 2)), undefined, "과목 줄 빈 칸은 색 없음");

// 6-2) 과목 줄 색 — 자습·복도=진한 초록, 교과목=진한 남색 (흰 글자), 수업=없음
const fontColor = (r: number, c: number) => (ws.getCell(r, c).font?.color as { argb?: string } | undefined)?.argb;
assert.equal(fillOf(r1, g2), GREEN);
assert.equal(fontColor(r1, g2), "FFFFFFFF");
assert.equal(fillOf(7, hallFrom), GREEN, "복도");
assert.equal(fontColor(7, hallFrom), "FFFFFFFF");
assert.equal(fillOf(7, special), NAVY, "교과목(글자는 비워 둠)");
assert.equal(fontColor(7, special), "FFFFFFFF");
assert.equal(fillOf(r1, g1), undefined, "수업은 색 없음");
const sideStyle = (r: number, c: number, side: "top" | "left" | "bottom" | "right") => ws.getCell(r, c).border?.[side]?.style;
assert.equal(sideStyle(r1, col(2, 15), "right"), "medium", "색칠 칸 오른쪽은 중간 굵기");
assert.equal(sideStyle(r1, g2 + 1, "top"), "medium");
assert.equal(sideStyle(r1 + 1, g2 + 1, "top"), "medium", "아래 칸의 윗선도 같은 굵기");

// 6-3) 학년별 바깥 테두리 = 가장 굵은 선, 교시/정부 칸 사이는 중간 굵기
const lastRow = 9; // 가상 시험은 2교시까지: 4~9행
assert.equal(sideStyle(2, g1, "top"), "thick");
assert.equal(sideStyle(5, g1, "left"), "thick");
assert.equal(sideStyle(5, g2 - 1, "right"), "thick", "1학년 오른쪽 끝");
assert.equal(sideStyle(5, g2, "left"), "thick", "2학년 왼쪽 끝 (같은 선)");
assert.equal(sideStyle(5, g3 - 1, "right"), "thick");
assert.equal(sideStyle(lastRow, g1, "bottom"), "thick");
assert.equal(sideStyle(lastRow, g3, "bottom"), "thick");
assert.equal(sideStyle(5, col(2, 5), "left"), "thin", "학년 안쪽 칸 사이는 얇은 선");
assert.equal(sideStyle(5, 2, "left"), "medium", "A·B 열 사이");
assert.equal(sideStyle(2, 2, "top"), "medium");

// 7) 미배정 슬롯은 경고, 빈 시험은 시트 없음
const broken: Exam = { ...exam, assignments: exam.assignments.slice(1) };
assert.ok(buildSupervisionSheetWorkbook(broken).warnings.some((w) => w.includes("미배정")));
assert.equal(buildSupervisionSheetWorkbook(createEmptyExam("빈 시험")).workbook.worksheets.length, 0);

// 8) AI감독심화버전 — 정·부감독이 있는 고사실의 복도감독은 교시 블록 아래 「복도」 줄에 적는다
{
  const DAY = "2026-12-15";
  const adv: Exam = createEmptyExam("심화시험");
  adv.dutyDemandFillMode = "aiAdvanced";
  adv.gradeSchedule = [
    { grade: 1, startDate: DAY, endDate: DAY },
    { grade: 2, startDate: DAY, endDate: DAY },
    { grade: 3, startDate: "", endDate: "" },
  ];
  adv.teachers = ["정1", "부1", "정2", "부2", "정3", "부3", "정4", "부4", "정5", "부5", "복1", "복2", "복3", "복4"].map(teacher);
  const advType = (name: string) => adv.dutyTypes.find((d) => d.name === name)!.id;
  let k = 0;
  const advSlot = (period: number, roomId: string, duty: string, teacherId: string) => {
    const id = `v${k++}`;
    adv.dutySlots.push({ id, date: DAY, period, roomId, dutyTypeId: advType(duty) });
    adv.assignments.push({ id: `a${id}`, teacherId, dutySlotId: id, fixed: false });
  };
  // 2교시: 1학년 1·2·4·10반 + 2학년 4층정보실·2층과학실B (1학년 시험이 있으므로 4층은 1-11 복도감독이 맡는다)
  const classRooms = [1, 2, 4, 10];
  classRooms.forEach((c, i) => {
    advSlot(2, `r1-${c}`, "정감독", `정${i + 1}`);
    advSlot(2, `r1-${c}`, "부감독", `부${i + 1}`);
  });
  advSlot(2, "r2-4층정보실", "정감독", "정5");
  advSlot(2, "r2-4층정보실", "부감독", "부5");
  advSlot(2, "r2-2층과학실B", "정감독", "정5");
  advSlot(2, "r2-2층과학실B", "부감독", "부5");
  advSlot(2, "r1-2", "복도감독", "복1"); // 1·2반 → 2반
  advSlot(2, "r1-6", "복도감독", "복2"); // 4반 → 6반
  advSlot(2, "r1-11", "복도감독", "복3"); // 10반 + 4층 → 11반
  advSlot(2, "r2-2층과학실A", "복도감독", "복4"); // 2층과학실B → 과학실A
  adv.examSlots = [
    { id: "x1", date: DAY, period: 2, grade: 1, subject: "수학", classes: [1, 2, 4, 10] },
    { id: "x2", date: DAY, period: 2, grade: 2, subject: "음악", classes: [20, 22] }, // 4층정보실(20)·2층과학실B(22)
  ];

  const built = buildSupervisionSheetWorkbook(adv);
  assert.deepEqual(built.warnings, [], "복도감독이 정/부와 겹친다는 경고가 없어야 한다");
  const sheet = built.workbook.worksheets[0];
  const mergeAt = (r: number, c: number) => {
    const merges = (sheet.model as unknown as { merges: string[] }).merges;
    return merges.find((m) => m.startsWith(`${sheet.getCell(r, c).address}:`));
  };
  const colOf = (g: number, label: string | number) => {
    let start = 0;
    for (let c = 3; c <= sheet.columnCount && !start; c++) if (sheet.getCell(2, c).value === `${g}학년`) start = c;
    for (let c = start; c <= sheet.columnCount; c++) if (String(sheet.getCell(3, c).value) === String(label)) return c;
    throw new Error(`${g}학년 ${label} 열 없음`);
  };

  // 1교시는 3줄(4~6행), 2교시는 정·부 + 복도 줄까지 4줄(7~10행)
  assert.equal(sheet.getCell(8, 2).value, "정");
  assert.equal(sheet.getCell(9, 2).value, "부");
  assert.equal(sheet.getCell(10, 2).value, "복도");
  assert.equal(sheet.getRow(10).height, 100, "복도 줄 높이는 감독명 줄과 같다");
  assert.equal(mergeAt(7, 1), "A7:A10", "교시 칸은 복도 줄까지 합친다");
  assert.equal(sheet.getCell(8, colOf(1, 1)).value, "정1", "정/부 이름은 그대로");
  assert.equal(sheet.getCell(9, colOf(1, 10)).value, "부4");

  // 복도감독 이름: 같은 복도감독이 맡는 시험반 열을 병합
  const a = (r: number, c: number) => sheet.getCell(r, c).address;
  assert.equal(sheet.getCell(10, colOf(1, 1)).value, "복1");
  assert.equal(mergeAt(10, colOf(1, 1)), `${a(10, colOf(1, 1))}:${a(10, colOf(1, 2))}`, "1·2반은 2반 복도감독 한 칸");
  assert.equal(sheet.getCell(10, colOf(1, 4)).value, "복2");
  assert.equal(mergeAt(10, colOf(1, 4)), undefined, "4반만 시험이면 한 칸");
  assert.equal(sheet.getCell(10, colOf(1, 10)).value, "복3");
  assert.equal(sheet.getCell(10, colOf(2, "2층과학실B")).value, "복4");
  assert.equal(sheet.getCell(10, colOf(2, "4층정보실")).value, "1-11", "4층은 1-11 복도감독이 맡는다는 표시만");
  assert.equal(sheet.getCell(10, colOf(2, "4층정보실")).alignment?.textRotation, "vertical", "이름은 세로쓰기");

  // 복도감독이 한 번만 세어지도록 4층 칸에는 이름이 없다 (감독 횟수 조회는 칸 안의 글자를 센다)
  const names: string[] = [];
  sheet.eachRow((row) => row.eachCell((cell) => typeof cell.value === "string" && names.push(cell.value)));
  assert.equal(names.filter((n) => n === "복3").length, 1);

  // 심화버전이 아니면 기존 그대로: 복도 줄 없이 3줄, 정/부와 겹치면 정/부만 표시하고 경고
  const plain = buildSupervisionSheetWorkbook({ ...adv, dutyDemandFillMode: "withHall" });
  assert.ok(plain.warnings.some((w) => w.includes("겹쳐")));
  assert.notEqual(plain.workbook.worksheets[0].getCell(10, 2).value, "복도");
}

// 9) 파일 내보내기 3 — 과목 줄에 교과명(흰색 굵게), 좁으면 옆 빈 칸까지 병합, 시험 없는 학년 열은 뺀다
{
  const DAY = "2026-12-16";
  const sub: Exam = createEmptyExam("교과명시험");
  sub.gradeSchedule = [
    { grade: 1, startDate: DAY, endDate: DAY },
    { grade: 2, startDate: DAY, endDate: DAY },
    { grade: 3, startDate: "", endDate: "" },
  ];
  const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  sub.examSlots = [
    // 2교시: 화학은 2층음악실A·과학실A·과학실C (사이에 빈 과학실B), 물질과 에너지는 4층음악실B·4층정보실
    { id: "t1", date: DAY, period: 2, grade: 2, subject: "화학", classes: [16, 17, 18] },
    { id: "t2", date: DAY, period: 2, grade: 2, subject: "물질과 에너지", classes: [19, 20] },
    // 3교시: 같은 교과가 2층음악실A 와 4층음악실B·4층정보실로 나뉨
    { id: "t3", date: DAY, period: 3, grade: 2, subject: "현대사회와 윤리", classes: [16, 19, 20] },
    // 4교시: 학년 전체 시험
    { id: "t4", date: DAY, period: 4, grade: 2, subject: "독서와 작문", classes: range(1, 15) },
    { id: "t5", date: DAY, period: 4, grade: 1, subject: "공통영어2", classes: range(1, 13) },
  ];

  const labeled = buildSupervisionSheetWorkbook(sub, SUBJECT_SHEET_OPTIONS);
  const plain = buildSupervisionSheetWorkbook(sub);
  const ls = labeled.workbook.worksheets[0];
  const ps = plain.workbook.worksheets[0];
  const headers = (s: typeof ls) => {
    const out: string[] = [];
    for (let c = 3; c <= s.columnCount; c++) {
      const cell = s.getCell(2, c);
      if (cell.master.address === cell.address && typeof cell.value === "string") out.push(cell.value);
    }
    return out;
  };
  assert.deepEqual(headers(ls), ["1학년", "2학년"], "시험·감독이 없는 3학년 열은 뺀다");
  assert.deepEqual(headers(ps), ["1학년", "2학년", "3학년"], "기존 감독표는 3학년 열을 그대로 둔다");
  assert.ok(!labeled.warnings.some((w) => w.includes("열이 없는 고사실")), "뺀 학년의 고사실은 경고하지 않는다");
  // 시험은 없어도 감독 칸이 있으면 그 학년은 남긴다 (특별실 번호표에 없는 방이라도 이름 「3-」으로 학년을 안다)
  {
    const withRoom: Exam = {
      ...sub,
      rooms: [...sub.rooms, { id: "r3-어학실", name: "3-어학실" }],
      teachers: [teacher("어")],
      dutySlots: [{ id: "q1", date: DAY, period: 2, roomId: "r3-어학실", dutyTypeId: sub.dutyTypes.find((d) => d.name === "정감독")!.id }],
      assignments: [{ id: "aq1", teacherId: "어", dutySlotId: "q1", fixed: false }],
    };
    const kept = buildSupervisionSheetWorkbook(withRoom, SUBJECT_SHEET_OPTIONS).workbook.worksheets[0];
    assert.deepEqual(headers(kept), ["1학년", "2학년", "3학년"], "3학년 방에 감독 칸이 있으면 3학년 열을 남긴다");
  }

  const colIn = (s: typeof ls, g: number, label: string | number) => {
    let start = 0;
    for (let c = 3; c <= s.columnCount && !start; c++) if (s.getCell(2, c).value === `${g}학년`) start = c;
    for (let c = start; c <= s.columnCount; c++) if (String(s.getCell(3, c).value) === String(label)) return c;
    throw new Error(`${g}학년 ${label} 열 없음`);
  };
  const c2 = (label: string | number) => colIn(ls, 2, label);
  const mergeIn = (r: number, c: number) => {
    const merges = (ls.model as unknown as { merges: string[] }).merges;
    return merges.find((m) => m.startsWith(`${ls.getCell(r, c).address}:`));
  };
  const span = (r: number, from: number, to: number) => `${ls.getCell(r, from).address}:${ls.getCell(r, to).address}`;
  const P2 = 7; // 2교시 과목 줄 (교시마다 3줄)
  const P3 = 10;
  const P4 = 13;

  // 글자: 흰색 굵게, 남색 칸
  const music = c2("2층음악실A");
  assert.equal(ls.getCell(P2, music).value, "화학");
  assert.equal(ls.getCell(P2, music).font?.bold, true);
  assert.equal((ls.getCell(P2, music).font?.color as { argb?: string } | undefined)?.argb, "FFFFFFFF");
  assert.equal(
    (ls.getCell(P2, music).fill as { fgColor?: { argb?: string } } | undefined)?.fgColor?.argb,
    "FF1F3864",
  );
  assert.equal(ps.getCell(P2, colIn(ps, 2, "2층음악실A")).value, null, "기존 감독표는 교과명을 비워 둔다");

  // 2교시: 화학은 빈 과학실B를 사이에 두고 한 칸으로 합친다 (교과명 한 번)
  assert.equal(mergeIn(P2, music), span(P2, music, c2("2층과학실C")));
  // 물질과 에너지는 왼쪽(화학 시험)으로 못 가고 오른쪽 빈 기술실까지만 (통합교육실은 붙이지 않는다)
  assert.equal(ls.getCell(P2, c2("4층음악실B")).value, "물질과 에너지");
  assert.equal(mergeIn(P2, c2("4층음악실B")), span(P2, c2("4층음악실B"), c2("기술실")));

  // 3교시: 같은 교과가 나뉘어 있으면 사이 빈 칸까지 합쳐 교과명을 한 번 적는다
  assert.equal(ls.getCell(P3, music).value, "현대사회와 윤리");
  assert.equal(mergeIn(P3, music), span(P3, music, c2("4층정보실")));
  assert.equal(mergeIn(P3, c2(15)), undefined, "반 칸은 건드리지 않는다");

  // 4교시: 학년 전체 시험 — 1학년은 통합교육실까지 한 칸, 2학년 통합교육실(색만)에는 교과명을 적지 않는다
  assert.equal(ls.getCell(P4, colIn(ls, 1, 1)).value, "공통영어2");
  assert.equal(ls.getCell(P4, c2(1)).value, "독서와 작문");
  assert.equal(mergeIn(P4, c2(1)), span(P4, c2(1), c2(15)));
  assert.equal(ls.getCell(P4, c2("2층통합교육실")).value, null);
  assert.equal(
    (ls.getCell(P4, c2("2층통합교육실")).fill as { fgColor?: { argb?: string } } | undefined)?.fgColor?.argb,
    "FF1F3864",
    "통합교육실은 색은 그대로",
  );
}

// 10) 옮겨 둔 복도감독 위치 · 「파일 내보내기 3」의 2층 특별실 복도 넓히기와 빈 칸 병합
{
  const DAY = "2026-12-15";
  const ex: Exam = createEmptyExam("복도위치시험");
  ex.dutyDemandFillMode = "aiAdvanced";
  ex.gradeSchedule = [
    { grade: 1, startDate: DAY, endDate: DAY },
    { grade: 2, startDate: DAY, endDate: DAY },
    { grade: 3, startDate: "", endDate: "" },
  ];
  ex.teachers = ["가", "나", "다", "라", "마", "바", "사", "아", "자", "차", "카", "타", "복1", "복2", "복3"].map(teacher);
  const exType = (name: string) => ex.dutyTypes.find((d) => d.name === name)!.id;
  let n = 0;
  const put = (period: number, roomId: string, duty: string, teacherId: string) => {
    const id = `w${n++}`;
    ex.dutySlots.push({ id, date: DAY, period, roomId, dutyTypeId: exType(duty) });
    ex.assignments.push({ id: `a${id}`, teacherId, dutySlotId: id, fixed: false });
  };
  // 2교시: 1학년 1-10 + 2학년 2층음악실A·과학실A·과학실C·4층정보실. 1-11 복도감독을 사이트에서 1-10으로 옮겨 둔 경우
  put(2, "r1-10", "정감독", "가");
  put(2, "r1-10", "부감독", "나");
  put(2, "r2-2층음악실A", "정감독", "다");
  put(2, "r2-2층음악실A", "부감독", "라");
  put(2, "r2-2층과학실A", "정감독", "마");
  put(2, "r2-2층과학실A", "부감독", "바");
  put(2, "r2-2층과학실C", "정감독", "사");
  put(2, "r2-2층과학실C", "부감독", "아");
  put(2, "r2-4층정보실", "정감독", "자");
  put(2, "r2-4층정보실", "부감독", "차");
  put(2, "r1-10", "복도감독", "복1"); // 규칙 위치는 1-11
  put(2, "r2-2층과학실A", "복도감독", "복2");
  // 3교시: 2학년 4층음악실B만 시험 (1학년 시험 없음 → 규칙 위치 4층정보실), 복도감독을 4층음악실B로 옮겨 둔 경우
  put(3, "r2-4층음악실B", "정감독", "카");
  put(3, "r2-4층음악실B", "부감독", "타");
  put(3, "r2-4층음악실B", "복도감독", "복3");
  ex.examSlots = [
    { id: "y1", date: DAY, period: 2, grade: 1, subject: "수학", classes: [10] },
    { id: "y2", date: DAY, period: 2, grade: 2, subject: "화학", classes: [16, 17, 18] },
    { id: "y3", date: DAY, period: 2, grade: 2, subject: "정보", classes: [20] },
    { id: "y4", date: DAY, period: 3, grade: 2, subject: "음악", classes: [19] },
  ];

  const base = buildSupervisionSheetWorkbook(ex);
  const sub = buildSupervisionSheetWorkbook(ex, SUBJECT_SHEET_OPTIONS);
  assert.deepEqual(base.warnings, [], "옮겨 둔 복도감독도 정/부와 겹친다는 경고 없이 「복도」 줄에 적는다");
  assert.deepEqual(sub.warnings, []);
  const bs = base.workbook.worksheets[0];
  const ss = sub.workbook.worksheets[0];
  const colAt = (s: typeof bs, g: number, label: string | number) => {
    let start = 0;
    for (let c = 3; c <= s.columnCount && !start; c++) if (s.getCell(2, c).value === `${g}학년`) start = c;
    for (let c = start; c <= s.columnCount; c++) if (String(s.getCell(3, c).value) === String(label)) return c;
    throw new Error(`${g}학년 ${label} 열 없음`);
  };
  const mergeAtIn = (s: typeof bs, r: number, c: number) =>
    (s.model as unknown as { merges: string[] }).merges.find((m) => m.startsWith(`${s.getCell(r, c).address}:`));
  const spanIn = (s: typeof bs, r1: number, c1: number, r2: number, c2: number) =>
    `${s.getCell(r1, c1).address}:${s.getCell(r2, c2).address}`;
  // 1교시는 비어 있어 3줄(4~6행), 2교시 7~10행(복도 줄 10), 3교시 11~14행(복도 줄 14)
  const [L2, N2a, N2b, H2, H3] = [7, 8, 9, 10, 14];
  for (const s of [bs, ss]) {
    assert.equal(s.getCell(H2, 2).value, "복도");
    assert.equal(s.getCell(H2, colAt(s, 1, 10)).value, "복1", "1-10으로 옮긴 복도감독도 1-10 칸에 적는다");
    assert.equal(s.getCell(H2, colAt(s, 2, "4층정보실")).value, "1-10", "4층 칸에는 실제로 선 교실 「1-10」");
    assert.equal(s.getCell(H3, 2).value, "복도", "4층만 시험인 교시도 「복도」 줄을 둔다");
    assert.equal(s.getCell(H3, colAt(s, 2, "4층음악실B")).value, "복3", "4층음악실B로 옮긴 복도감독");
  }

  // 2층 특별실 복도감독: 기존은 규칙대로 2층음악실A~과학실A, 「파일 내보내기 3」은 시험 있는 과학실C까지
  const bMusic = colAt(bs, 2, "2층음악실A");
  assert.equal(bs.getCell(H2, bMusic).value, "복2");
  assert.equal(mergeAtIn(bs, H2, bMusic), spanIn(bs, H2, bMusic, H2, colAt(bs, 2, "2층과학실A")));
  const sMusic = colAt(ss, 2, "2층음악실A");
  assert.equal(ss.getCell(H2, sMusic).value, "복2");
  assert.equal(mergeAtIn(ss, H2, sMusic), spanIn(ss, H2, sMusic, H2, colAt(ss, 2, "2층과학실C")), "2층음악실A~과학실C 한 칸");
  const names: string[] = [];
  ss.eachRow((row) =>
    row.eachCell((cell) => {
      // 병합 칸은 모든 칸이 첫 칸 값을 돌려주므로 첫 칸만 센다
      if (cell.master.address === cell.address && typeof cell.value === "string") names.push(cell.value);
    }),
  );
  assert.equal(names.filter((x) => x === "복2").length, 1, "복도감독 이름은 한 번만");

  // 빈 칸 병합 (「파일 내보내기 3」만): 정/부 두 줄을 한 번에, 이어진 빈 열끼리
  const s2 = (label: string | number) => colAt(ss, 2, label);
  assert.equal(mergeAtIn(ss, N2a, s2(1)), spanIn(ss, N2a, s2(1), N2b, s2(15)), "2학년 1~15반 빈 칸은 정/부 두 줄째 한 칸");
  assert.equal(mergeAtIn(ss, N2a, s2("2층과학실B")), spanIn(ss, N2a, s2("2층과학실B"), N2b, s2("2층과학실B")), "빈 칸 하나도 정/부를 합친다");
  assert.equal(mergeAtIn(ss, N2a, s2("기술실")), spanIn(ss, N2a, s2("기술실"), N2b, s2("2층통합교육실")));
  assert.equal(ss.getCell(N2a, s2("2층과학실A")).value, "마", "감독이 있는 칸은 그대로");
  assert.equal(ss.getCell(N2b, s2("2층과학실A")).value, "바");
  assert.equal(mergeAtIn(bs, N2a, colAt(bs, 2, 1)), undefined, "기존 감독표는 빈 칸을 병합하지 않는다");
  // 복도 줄은 복도 줄끼리
  const s1 = (label: string | number) => colAt(ss, 1, label);
  assert.equal(mergeAtIn(ss, H2, s1(1)), spanIn(ss, H2, s1(1), H2, s1(9)), "1학년 1~9반 빈 복도 칸");
  assert.equal(mergeAtIn(ss, H2, s1(11)), spanIn(ss, H2, s1(11), H2, s1("1층통합교육실")));
  assert.equal(mergeAtIn(ss, H2, s2(1)), spanIn(ss, H2, s2(1), H2, s2(15)));
  assert.equal(mergeAtIn(ss, H2, s1("1층통합교육실")), undefined, "학년 경계는 넘지 않는다");
  // 과목 줄은 과목 줄끼리 (교과명 넓히기가 먼저: 「수학」은 1-10~1-11)
  assert.equal(ss.getCell(L2, s1(10)).value, "수학");
  assert.equal(mergeAtIn(ss, L2, s1(10)), spanIn(ss, L2, s1(10), L2, s1(11)));
  assert.equal(mergeAtIn(ss, L2, s1(1)), spanIn(ss, L2, s1(1), L2, s1(9)), "1학년 1~9반 빈 과목 칸");
  assert.equal(mergeAtIn(ss, L2, s2(1)), spanIn(ss, L2, s2(1), L2, s2(15)));
  assert.equal(mergeAtIn(bs, L2, colAt(bs, 1, 1)), undefined, "기존 감독표 과목 줄은 그대로");
  // 빈 칸 음영: 빨강, 강조 2, 40% 더 밝게 (D99694) — 한 칸짜리까지, 과목·정부·복도 줄 모두. 감독 칸·교과 칸은 그대로
  const EMPTY = "FFD99694";
  const fillIn = (s: typeof bs, r: number, c: number) =>
    (s.getCell(r, c).fill as { fgColor?: { argb?: string } } | undefined)?.fgColor?.argb;
  assert.equal(fillIn(ss, N2a, s2(1)), EMPTY, "여러 열을 합친 정/부 빈 칸");
  assert.equal(fillIn(ss, N2b, s2(15)), EMPTY, "병합 범위의 모든 칸에 칠한다");
  assert.equal(fillIn(ss, N2a, s2("2층과학실B")), EMPTY, "한 칸짜리 빈 칸도");
  assert.equal(fillIn(ss, H2, s1(1)), EMPTY, "복도 줄 빈 칸");
  assert.equal(fillIn(ss, L2, s1(1)), EMPTY, "과목 줄 빈 칸");
  assert.equal(fillIn(ss, L2, s1(10)), "FF1F3864", "교과 칸은 남색 그대로");
  assert.notEqual(fillIn(ss, N2a, s2("2층과학실A")), EMPTY, "감독이 있는 칸은 칠하지 않는다");
  assert.notEqual(fillIn(ss, H2, s1(10)), EMPTY, "복도감독 이름 칸은 칠하지 않는다");
  assert.notEqual(fillIn(ss, H2, s2("4층정보실")), EMPTY, "다른 학년 복도감독 표시(「1-10」) 칸도 칠하지 않는다");
  assert.equal(fillIn(ss, H2, s2("4층음악실B")), EMPTY, "한 칸짜리 복도 줄 빈 칸도 칠한다");
  assert.equal(ss.getCell(L2, s1(1)).border?.bottom?.style, "thin", "빈 칸 테두리는 보통 선");
  for (const r of [L2, N2a, N2b, H2]) {
    for (let c = 3; c <= bs.columnCount; c++) assert.notEqual(fillIn(bs, r, c), EMPTY, "기존 감독표는 빈 칸 음영 없음");
  }

  // 교시 구분선 (「파일 내보내기 3」만): 교시 블록 1교시 4~6행, 2교시 7~10행, 3교시 11~14행의 위·아래가 굵은 선
  const lastGrid = s2("2층통합교육실");
  for (let c = 1; c <= lastGrid; c++) {
    for (const r of [4, 7, 11]) {
      assert.equal(ss.getCell(r, c).border?.top?.style, "thick", `${r}행 ${c}열: 교시 위 굵은 선`);
      assert.equal(ss.getCell(r - 1, c).border?.bottom?.style, "thick", `${r - 1}행 ${c}열: 교시 아래 굵은 선`);
    }
    assert.equal(ss.getCell(14, c).border?.bottom?.style, "thick", "마지막 교시 아래");
  }
  assert.equal(bs.getCell(7, 1).border?.top?.style, "thin", "기존 감독표의 교시 구분은 그대로");

  // 이름 검색 강조: 교시 블록의 이름 줄(과목 줄 제외)에만, 감독 수 조회 칸을 그대로 쓴다
  type Cf = {
    ref: string;
    rules: Array<{ priority: number; formulae: string[]; style: { fill?: { bgColor?: { argb?: string } } } }>;
  };
  const cfs = (s: typeof bs) => (s as unknown as { conditionalFormattings: Cf[] }).conditionalFormattings;
  assert.equal(cfs(bs).length, 0, "기존 감독표는 조건부 서식 없음");
  const last = ss.getColumn(lastGrid).letter;
  assert.deepEqual(cfs(ss).slice(0, 3).map((x) => x.ref), [`C5:${last}6`, `C8:${last}10`, `C12:${last}14`]);
  // 우선순위가 블록끼리 겹치면 엑셀에서 두 번째 교시부터 흰색 규칙이 이름 강조를 이긴다
  assert.deepEqual(cfs(ss).flatMap((x) => x.rules.map((r) => r.priority)), [1, 2, 3, 4, 5, 6, 7]);
  // 과목 줄은 연한 빨강 칸만 검색 중 흰색 (교과·자습·복도 칸은 들어가지 않는다)
  const shaded = cfs(ss)[3].ref.split(" ");
  const rangeOf = (r: number, from: number, to: number) => `${ss.getColumn(from).letter}${r}:${ss.getColumn(to).letter}${r}`;
  assert.ok(shaded.includes(rangeOf(L2, s1(1), s1(9))), "2교시 1학년 빈 과목 칸");
  assert.ok(!shaded.some((x) => x.startsWith(`${ss.getColumn(s1(10)).letter}${L2}:`)), "교과 칸은 그대로");
  let input = "";
  ss.getRow(5).eachCell((cell) => {
    if (cell.value === "이름") input = `$${ss.getColumn(cell.col).letter}$6`;
  });
  assert.ok(input, "이름 검색 칸");
  const [found, others] = cfs(ss)[0].rules;
  assert.equal(found.formulae[0], `AND(${input}<>"",ISNUMBER(SEARCH(${input},C5)))`);
  assert.equal(found.style.fill?.bgColor?.argb, EMPTY, "검색한 이름은 연한 빨강");
  assert.equal(others.formulae[0], `${input}<>""`, "빈 칸까지 모두");
  assert.equal(others.style.fill?.bgColor?.argb, "FFFFFFFF", "검색한 이름이 아닌 칸은 흰색");
  assert.equal(cfs(ss)[3].rules[0].formulae[0], `${input}<>""`);
  assert.equal(cfs(ss)[3].rules[0].style.fill?.bgColor?.argb, "FFFFFFFF");
}

// 11) 「파일 내보내기 3」: 수업 중인 학년의 「수업」 칸도 빈 칸과 같은 색
{
  const [DAY1, DAY2] = ["2026-12-14", "2026-12-15"];
  const ex: Exam = createEmptyExam("수업음영시험");
  ex.gradeSchedule = [
    { grade: 1, startDate: DAY2, endDate: DAY2 },
    { grade: 2, startDate: DAY1, endDate: DAY2 },
    { grade: 3, startDate: "", endDate: "" },
  ];
  ex.teachers = ["가", "나", "다", "라"].map(teacher);
  const exType = (name: string) => ex.dutyTypes.find((d) => d.name === name)!.id;
  let n = 0;
  const put = (date: string, roomId: string, duty: string, teacherId: string) => {
    const id = `s${n++}`;
    ex.dutySlots.push({ id, date, period: 1, roomId, dutyTypeId: exType(duty) });
    ex.assignments.push({ id: `a${id}`, teacherId, dutySlotId: id, fixed: false });
  };
  put(DAY1, "r2-1", "정감독", "가");
  put(DAY1, "r2-1", "부감독", "나");
  put(DAY2, "r1-1", "정감독", "다");
  put(DAY2, "r1-1", "부감독", "라");
  ex.examSlots = [
    { id: "z1", date: DAY1, period: 1, grade: 2, subject: "국어", classes: [1] },
    { id: "z2", date: DAY2, period: 1, grade: 1, subject: "영어", classes: [1] },
  ];
  const sheetFor = (options?: typeof SUBJECT_SHEET_OPTIONS) =>
    buildSupervisionSheetWorkbook(ex, options).workbook.worksheets[0];
  const s = sheetFor(SUBJECT_SHEET_OPTIONS);
  const fill = (ws: typeof s, r: number, c: number) =>
    (ws.getCell(r, c).fill as { fgColor?: { argb?: string } } | undefined)?.fgColor?.argb;
  // 1교시 = 4행(과목 줄)·5~6행(정/부). C열부터 1학년 1반
  assert.equal(s.getCell(4, 3).value, "수업");
  assert.equal(fill(s, 4, 3), "FFD99694", "「수업」 글자 칸");
  assert.equal(fill(s, 5, 3), "FFD99694", "그 아래 빈 덩어리(정)");
  assert.equal(fill(s, 6, 3), "FFD99694", "그 아래 빈 덩어리(부)");
  const cfRefs = (s as unknown as { conditionalFormattings: Array<{ ref: string }> }).conditionalFormattings;
  assert.ok(cfRefs[cfRefs.length - 1].ref.split(" ").some((x) => x.startsWith("C4:")), "「수업」 글자 칸도 검색 중 흰색");
  const plain = sheetFor();
  assert.equal(plain.getCell(4, 3).value, "수업");
  for (const r of [4, 5, 6]) assert.notEqual(fill(plain, r, 3), "FFD99694", "기존 감독표의 수업 칸은 그대로");

  // 「파일 내보내기 3」의 감독시간표(일별): 날짜별 파일의 시트가 「전체」 파일의 같은 날짜 시트와 같다
  const whole = buildSupervisionSheetWorkbook(ex, SUBJECT_SHEET_OPTIONS).workbook;
  const byDay = buildSubjectSupervisionSheetWorkbooksByDay(ex);
  assert.deepEqual(
    byDay.map((d) => d.filename),
    ["수업음영시험_감독시간표_12.14(월).xlsx", "수업음영시험_감독시간표_12.15(화).xlsx"],
  );
  const snapshot = (ws: typeof s) => {
    const m = ws.model as unknown as { merges: string[]; rows: unknown; conditionalFormattings: unknown };
    return JSON.stringify([ws.name, m.merges, m.rows, m.conditionalFormattings]);
  };
  byDay.forEach((d, i) => {
    assert.equal(d.workbook.worksheets.length, 1);
    assert.equal(snapshot(d.workbook.worksheets[0]), snapshot(whole.worksheets[i]), `${d.date} 일별 = 전체의 같은 시트`);
  });
  // 기존(내보내기 2) 일별 파일 이름·양식은 그대로
  const oldByDay = buildSupervisionSheetWorkbooksByDay(ex);
  assert.equal(oldByDay[0].filename, "수업음영시험_감독시간표_12.14(월).xlsx");
  assert.notEqual(fill(oldByDay[0].workbook.worksheets[0], 5, 3), "FFD99694");
}

// 12) 「파일 내보내기 3」: 시험 없는 3학년은 수업 있는 날 반 열을 두고 수업 교사 이름을 적는다
{
  const [MON, TUE] = ["2026-12-14", "2026-12-15"];
  const ex: Exam = createEmptyExam("수업교사시험");
  ex.gradeSchedule = [
    { grade: 1, startDate: TUE, endDate: TUE },
    { grade: 2, startDate: MON, endDate: TUE },
    { grade: 3, startDate: "", endDate: "" },
  ];
  ex.teachers = ["가", "나", "다", "라"].map(teacher);
  const exType = (name: string) => ex.dutyTypes.find((d) => d.name === name)!.id;
  let n = 0;
  const put = (date: string, roomId: string, duty: string, teacherId: string) => {
    const id = `t${n++}`;
    ex.dutySlots.push({ id, date, period: 1, roomId, dutyTypeId: exType(duty) });
    ex.assignments.push({ id: `a${id}`, teacherId, dutySlotId: id, fixed: false });
  };
  put(MON, "r2-1", "정감독", "가");
  put(MON, "r2-1", "부감독", "나");
  put(TUE, "r1-1", "정감독", "다"); // 「다」는 감독도 하고 3학년 수업도 한다
  put(TUE, "r1-1", "부감독", "라");
  ex.examSlots = [
    { id: "u1", date: MON, period: 1, grade: 2, subject: "국어", classes: [1] },
    { id: "u2", date: TUE, period: 1, grade: 1, subject: "영어", classes: [1] },
  ];
  const lesson = (teacherId: string, weekday: "월" | "화", period: number, grade: 1 | 3, className: string) =>
    ({ id: `l${n++}`, teacherId, weekday, period, grade, className, subject: "과목" });
  ex.timetable = [
    lesson("다", "화", 1, 3, "1"),
    lesson("라", "화", 1, 3, "2"),
    lesson("다", "화", 2, 3, "1"), // 감독·시험이 없는 교시도 수업이 있으면 적는다
    lesson("가", "월", 1, 1, "1"), // 시험 보는 학년(1학년)의 수업은 적지 않는다
    lesson("가", "화", 5, 3, "1"), // 시험 교시 수(4) 밖은 적지 않는다
  ];

  const result = buildSupervisionSheetWorkbook(ex, SUBJECT_SHEET_OPTIONS);
  assert.deepEqual(result.warnings, [], "3학년 특별실은 열이 없다고 경고하지 않는다");
  const [mon, tue] = result.workbook.worksheets;
  type Sheet = typeof mon;
  const gradeCols = (s: Sheet, g: number) => {
    const out: number[] = [];
    for (let c = 3; c <= s.columnCount; c++) if (s.getCell(2, c).value === `${g}학년`) out.push(c);
    return out;
  };
  assert.equal(gradeCols(mon, 3).length, 0, "월요일은 3학년 수업이 없어 열이 없다");
  const third = gradeCols(tue, 3);
  assert.deepEqual(third.map((c) => tue.getCell(3, c).value), Array.from({ length: 13 }, (_, i) => i + 1), "반 열만");
  const [c1, c2, c3] = third;
  const merges = (tue.model as unknown as { merges: string[] }).merges;
  const at = (r: number, c: number) => tue.getCell(r, c).address;
  const fillOf = (r: number, c: number) =>
    (tue.getCell(r, c).fill as { fgColor?: { argb?: string } } | undefined)?.fgColor?.argb;
  assert.equal(tue.getCell(4, c1).value, "수업");
  assert.ok(merges.includes(`${at(4, c1)}:${at(4, c2)}`), "「수업」 과목 줄은 이어진 반끼리 한 칸");
  for (const [r, c, name] of [[5, c1, "다"], [5, c2, "라"], [8, c1, "다"]] as const) {
    assert.equal(tue.getCell(r, c).value, name);
    assert.ok(merges.includes(`${at(r, c)}:${at(r + 1, c)}`), "정/부 두 줄을 합친다");
  }
  // 이름 칸은 감독 칸처럼 흰색 | 열 음영 번갈아 (「수업」 글자 줄만 연한 빨강)
  assert.equal(fillOf(5, c1), undefined, "첫 반은 흰색");
  assert.equal(fillOf(5, c2), "FFFFF2CC", "둘째 반은 열 음영");
  assert.equal(fillOf(8, c1), undefined);
  assert.equal(fillOf(4, c1), "FFD99694", "「수업」 글자 줄");
  assert.equal(tue.getCell(5, c3).value, null, "수업이 없는 반은 비운다");
  assert.equal(tue.getCell(10, 1).value, null, "5교시 블록은 만들지 않는다");

  // 감독 수는 수업 교사 이름 칸을 빼고 센다
  const last = tue.getColumn(third[12]).letter;
  let formula = "";
  let search = "";
  tue.eachRow((row) =>
    row.eachCell((cell) => {
      const v = cell.value as { formula?: string } | null;
      if (v && typeof v === "object" && v.formula) formula = v.formula;
      if (cell.value === "이름") search = `$${tue.getColumn(cell.col).letter}$6`;
    }),
  );
  const count = (ref: string) => `COUNTIF(${ref},"*"&${search}&"*")`;
  const [a, b] = [tue.getColumn(c1).letter, tue.getColumn(c2).letter];
  assert.equal(
    formula,
    `IF(${search}="","",${count(`$C$2:$${last}$9`)}-${count(`$${a}$5:$${b}$5`)}-${count(`$${a}$8:$${a}$8`)})`,
  );

  // 기존 감독표는 3학년 열은 두되 수업 교사는 적지 않는다
  const plain = buildSupervisionSheetWorkbook(ex).workbook.worksheets[1];
  assert.equal(plain.getCell(5, gradeCols(plain, 3)[0]).value, null);

  // 일별 파일의 시트는 「전체」의 같은 날짜 시트와 같다 (월요일은 3학년 열 없이)
  const snapshot = (ws: Sheet) => {
    const m = ws.model as unknown as { merges: string[]; rows: unknown; conditionalFormattings: unknown };
    return JSON.stringify([ws.name, m.merges, m.rows, m.conditionalFormattings]);
  };
  // (위에서 getCell로 읽은 시트는 빈 칸이 생겨 있으므로 새로 만들어 비교한다)
  const whole = buildSupervisionSheetWorkbook(ex, SUBJECT_SHEET_OPTIONS).workbook;
  buildSubjectSupervisionSheetWorkbooksByDay(ex).forEach((d, i) => {
    assert.equal(snapshot(d.workbook.worksheets[0]), snapshot(whole.worksheets[i]), d.date);
  });

  // 고사실이 없는 반의 수업은 경고로 알린다
  ex.timetable.push(lesson("라", "화", 1, 3, "14"));
  assert.ok(
    buildSupervisionSheetWorkbook(ex, SUBJECT_SHEET_OPTIONS).warnings.some((w) => w.includes("3-14")),
    "반 열이 없는 수업",
  );

  // 교사 명단에서 지운 교사의 수업은 비워 두지 않고 표시 + 경고
  ex.timetable = [lesson("없는교사", "화", 1, 3, "1")];
  const gone = buildSupervisionSheetWorkbook(ex, SUBJECT_SHEET_OPTIONS);
  const goneTue = gone.workbook.worksheets[1];
  assert.equal(goneTue.getCell(5, gradeCols(goneTue, 3)[0]).value, "(교사 없음)");
  assert.ok(gone.warnings.some((w) => w.includes("교사 명단에 없는 수업 1건")), "지운 교사 경고");

  // 3학년 반에 감독 칸이 겹치면 감독을 적고 알린다
  ex.timetable = [lesson("다", "화", 1, 3, "1")];
  put(TUE, "r3-1", "자습감독", "라");
  const clash = buildSupervisionSheetWorkbook(ex, SUBJECT_SHEET_OPTIONS);
  const clashTue = clash.workbook.worksheets[1];
  assert.equal(clashTue.getCell(5, gradeCols(clashTue, 3)[0]).value, "라");
  assert.ok(clash.warnings.some((w) => w.includes("3-1: 감독 칸과 수업이 겹쳐")), "겹침 경고");
}

console.log("supervision-sheet regression: ok");
