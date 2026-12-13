import ExcelJS from "exceljs";
import type { DutySlot, Exam, Grade } from "@/lib/types";
import { classNumbersForRoomId } from "@/lib/roomClassMap";
import { dutyDemandFillModeOf } from "@/lib/generateDutyDemands";
import { examRoomHallPosts } from "@/lib/hallDutyPosts";
import { dayFileLabel, downloadBlobsSequentially, examDays } from "@/lib/io/dayExport";
import { downloadBlob, weekdayKo } from "@/lib/utils";

/**
 * 학교 양식 「정기시험 감독시간표」 엑셀 (날짜별 시트).
 * 열 = 학년별 반·특별실·통합교육실, 행 = 교시 블록(과목 줄 + 정/부 줄).
 *
 * - 열별 음영: 학년 안에서 흰색 | 연한 색 | 흰색 | 연한 색 … 으로 열을 구분한다 (머리글·이름 칸, 파스텔 톤).
 * - 테두리: 기본은 얇은 선, 학년별 바깥은 가장 굵은 선, 정/부 사이는 점선,
 *   과목 줄에 색이 들어가는 칸(교과목·자습·복도)은 중간 굵기 선.
 * - 과목 줄 색: 교과목=진한 남색, 자습·복도=진한 초록 (흰색 글자). 수업은 색 없음.
 * - 과목 줄은 수업/자습/복도만 채우고, 시험 교과명은 비워 둔다 (직접 입력, 남색 칸에 흰 글자로 보인다).
 * - 복도감독은 학년별 반 묶음(HALL_DUTY_GROUPS)으로 과목 줄의 "복도"와 이름 칸을 함께 병합한다.
 *   (한 묶음에 복도감독 이름이 둘 이상이면 이름은 각자의 반 칸에 둔다.)
 * - AI감독심화버전: 정·부감독이 있는 고사실의 복도감독은 그 교시 블록 아래에 「복도」 줄을 한 줄 더 두고,
 *   복도감독이 맡는 시험 고사실 열을 병합해 이름을 적는다 (hallDutyPosts.ts 규칙).
 *   1학년 시험이 같은 교시에 있어 1-11 복도감독이 맡는 4층 특별실 열에는 「1-11」만 적는다.
 *   사이트에서 복도감독 위치를 그 복도가 맡는 고사실로 옮겨 둔 경우(예: 1-11 → 1-10)도 같은 묶음으로 본다
 *   (4층 칸에는 실제 위치 「1-10」을 적는다).
 *
 * 「파일 내보내기 3」(SUBJECT_SHEET_OPTIONS)은 같은 양식에 아래만 다르다.
 * - 과목 줄 남색 칸에 시험 교과명을 흰색 굵은 글씨로 적는다. 칸이 좁으면 양옆의 빈 칸을 붙여 병합한다 (layoutExamLabels).
 * - 시험도 감독 칸도 없는 학년(예: 3학년)은 열을 통째로 뺀다. 단, 그날 STEP 6 시간표에 그 학년 수업이 있으면
 *   반 열만 두고 과목 줄에 「수업」, 이름 칸에 수업 교사 이름을 적는다 (칸 색은 「수업」 칸과 같고, 감독 수에는 세지 않는다).
 * - 2층 특별실 복도감독(2층과학실A) 칸은 시험이 있는 2층과학실C까지 넓혀 병합한다 (2층음악실A~2층과학실C).
 * - 감독·글자가 없는 빈 칸은 같은 학년 안에서 이어진 것끼리 병합한다. 과목 줄은 과목 줄끼리,
 *   정/부 두 줄은 한 번에(위아래까지), 「복도」 줄은 「복도」 줄끼리.
 *   빈 칸은 한 칸짜리까지 모두 연한 빨강(빨강, 강조 2, 40% 더 밝게)으로 칠해 감독 칸과 구분한다.
 *   수업 중인 학년의 「수업」 칸과 그 아래 빈 덩어리도 같은 색이다.
 * - 교시 블록 사이(머리글과 1교시 사이, 맨 아래 포함)는 가장 굵은 선.
 * - 이름 검색 칸(감독 수 조회)에 이름을 적으면 그 이름이 든 감독 칸과 수업 교사 칸만 연한 빨강이 되고,
 *   다른 이름 칸과 빈 칸·「수업」 칸은 흰색이 된다 (조건부 서식). 머리글과 교과·자습·복도 줄 색은 그대로다.
 */

/** 감독표 만들기 옵션 */
export type SupervisionSheetOptions = {
  /** 이 날짜 시트만 만든다 (일별 내보내기). 없으면 모든 시험일. */
  dates?: string[];
  /** 과목 줄에 시험 교과명을 적는다 (없으면 비워 두어 직접 입력) */
  subjectNames?: boolean;
  /** 시험도 감독 칸도 없는 학년의 열을 뺀다 */
  hideEmptyGrades?: boolean;
  /** 시험이 없는 학년은 그날 수업 교사 이름을 반 칸에 적는다 (hideEmptyGrades로 뺄 학년도 반 열은 남긴다) */
  lessonTeachers?: boolean;
  /** 2층 특별실 복도감독 칸을 시험이 있는 2층과학실C까지 넓혀 병합한다 */
  spanSecondFloorHall?: boolean;
  /** 빈 칸을 줄별로(과목 줄 / 정·부 두 줄 / 복도 줄) 같은 학년 안에서 병합하고 연한 빨강으로 칠한다 (수업 칸 포함) */
  mergeEmptyCells?: boolean;
  /** 교시 블록 사이에 가장 굵은 선을 긋는다 */
  thickPeriodLines?: boolean;
  /** 이름 검색 칸에 적은 이름의 감독·수업 교사 칸만 연한 빨강으로 보이게 하는 조건부 서식을 넣는다 */
  highlightSearch?: boolean;
};

/** 「파일 내보내기 3」 — 교과명을 적고 시험 없는 학년(3학년)은 수업 교사를 적는 감독표 (머리말의 「아래만 다르다」 항목 전부) */
export const SUBJECT_SHEET_OPTIONS: SupervisionSheetOptions = {
  subjectNames: true,
  hideEmptyGrades: true,
  lessonTeachers: true,
  spanSecondFloorHall: true,
  mergeEmptyCells: true,
  thickPeriodLines: true,
  highlightSearch: true,
};

/** 날짜 시트 한 장을 그릴 때 쓰는 옵션 */
type SheetLayout = {
  subjectNames: boolean;
  spanSecondFloorHall: boolean;
  mergeEmptyCells: boolean;
  thickPeriodLines: boolean;
  highlightSearch: boolean;
};

/** 2층 특별실 복도감독이 서는 곳과, 복도감독 규칙에는 없지만 「파일 내보내기 3」에서 그 칸에 함께 넣는 고사실 */
const SECOND_FLOOR_HALL = { grade: 2 as Grade, post: "2층과학실A", extra: ["2층과학실C"] };

const FONT = "맑은 고딕";
const GRADES: Grade[] = [1, 2, 3];

/** 양식의 특별실 열 순서 (3학년은 기술실이 맨 뒤) */
const SPECIAL_ORDER = [
  "2층음악실A",
  "2층과학실A",
  "2층과학실B",
  "2층과학실C",
  "4층음악실B",
  "4층정보실",
  "영어실",
  "수학실",
  "기술실",
];

/** 학년별 통합교육실 열 이름 (고사실 데이터에는 없어 열만 둔다) */
const INTEGRATED_LABEL: Record<Grade, string> = {
  1: "1층통합교육실",
  2: "2층통합교육실",
  3: "1층통합교육실",
};

/**
 * 복도감독 표시 묶음 (학년별 반 번호).
 * 복도감독이 있으면 과목 줄의 "복도"와 감독 이름 칸을 묶음 전체에 걸쳐 병합한다.
 */
const HALL_DUTY_GROUPS: Record<Grade, number[][]> = {
  1: [[1, 2, 3], [4, 5, 6], [7, 8, 9], [10, 11], [12, 13]],
  2: [[1, 2, 3], [4, 5, 6], [7, 8, 9], [10, 11, 12], [13, 14, 15]],
  3: [[1, 2, 3, 4], [5, 6, 7], [8, 9], [10, 11], [12, 13]],
};

/** 양식의 열 너비 (이름이 세로쓰기라 반·특별실 열이 모두 좁다) */
const PERIOD_COL_WIDTH = 15.5;
const ROLE_COL_WIDTH = 3.25;
const GRID_COL_WIDTH = 3.25;
const SIDE_COL_WIDTH = 9;

const FIRST_GRID_COL = 3; // A=교시, B=정/부

/** 행 높이: 과목 줄은 수업/자습 줄 높이로 통일, 감독명 줄은 5글자 이름도 여유 있게 고정 */
const LABEL_ROW_HEIGHT = 20.1;
const NAME_ROW_HEIGHT = 100;
const HEADER_ROW_MIN_HEIGHT = 117.75;

const THIN: ExcelJS.Border = { style: "thin", color: { argb: "FF000000" } };
/** 정/부 두 칸 사이의 구분선 (점선) */
const DOTTED: ExcelJS.Border = { style: "dotted", color: { argb: "FF000000" } };
/** 과목 줄 색칠 칸(교과목·자습·복도)의 테두리 */
const MEDIUM: ExcelJS.Border = { style: "medium", color: { argb: "FF000000" } };
/** 학년별 바깥 테두리 (가장 굵은 선) */
const THICK: ExcelJS.Border = { style: "thick", color: { argb: "FF000000" } };
const BOX: Partial<ExcelJS.Borders> = { top: THIN, left: THIN, bottom: THIN, right: THIN };

/**
 * 열별 음영 색 (연한 파스텔). 학년 안에서 두 번째·네 번째… 열에만 칠하고 첫 열부터 흰색 | 색 | 흰색 | 색 으로 번갈아 둔다.
 * 색은 노랑 → 하늘 → 연두 → 살구 → 연보라 → 분홍 순서로 돌려 쓴다.
 */
const COLUMN_PASTELS = ["FFFFF2CC", "FFDDEBF7", "FFE2EFDA", "FFFCE4D6", "FFE4DFEC", "FFFBE5EE"];

/** 과목 줄 색: 교과목=진한 남색, 자습·복도=진한 초록 (글자는 흰색) */
const LABEL_FILL_SUBJECT = "FF1F3864";
const LABEL_FILL_DUTY = "FF375623";
const WHITE = "FFFFFFFF";
/**
 * 「파일 내보내기 3」의 연한 빨강 — 엑셀 테마 「빨강, 강조 2, 40% 더 밝게」(C0504D → D99694).
 * 평소에는 빈 칸·수업 칸에 칠하고, 이름 검색 중에는 검색한 이름 칸에만 칠한다.
 */
const EMPTY_FILL = "FFD99694";

type ColKind = "class" | "special" | "integrated";

/** 심화버전 「복도」 줄에 적을 복도감독 한 곳 */
type ExamHallGroup = {
  slots: DutySlot[];
  /** 이름을 적고 병합할 열 */
  cols: GridColumn[];
  /** 같은 복도감독이 맡지만 다른 학년에 있는 열 — 이름 대신 refLabel만 적는다 */
  refCols: GridColumn[];
  refLabel: string;
};

type GridColumn = {
  grade: Grade;
  kind: ColKind;
  label: string;
  roomId?: string;
  col: number;
  /** 열별 음영 색 (ARGB). 없으면 흰색 */
  fill?: string;
};

type Role = "chief" | "assist" | "study" | "hall";

/** 시험 없는 학년의 그날 수업 한 칸 */
type Lesson = { grade: Grade; period: number; className: string; teachers: string[] };

/** 수업 교사 이름 칸의 과목 줄 그룹 — 이름 칸을 한 덩어리로 합치는 「수업」 그룹과 구분한다 */
const LESSON_GROUP = "lesson";

/** 시간표의 교사가 교사 명단에 없을 때 수업 칸에 적는 글자 */
const NO_TEACHER = "(교사 없음)";

type CellContent = {
  /** 과목 줄에 적는 글자 (수업·자습·복도). 시험 교과는 비운다 (교과명은 layoutExamLabels가 그룹 단위로 적는다). */
  label: string;
  /** 같은 값이 이어지면 과목 줄을 병합한다. 시험 교과는 `exam:교과명`. */
  group: string;
  chief?: string;
  assist?: string;
  /** 자습·복도·수업: 정/부 두 줄을 합쳐 한 칸에 이름 하나 */
  single?: string;
  /** single이 감독이 아니라 수업 교사 이름 */
  lesson?: boolean;
};

export type SupervisionSheetResult = {
  workbook: ExcelJS.Workbook;
  warnings: string[];
};

/** `options.dates`를 주면 그 날짜 시트만 만든다 (일별 내보내기). 없으면 모든 시험일. */
export function buildSupervisionSheetWorkbook(
  exam: Exam,
  options?: SupervisionSheetOptions,
): SupervisionSheetResult {
  const wb = new ExcelJS.Workbook();
  wb.creator = "설화고 시험감독표";
  wb.created = new Date();
  const warnings: string[] = [];

  const hideEmptyGrades = !!options?.hideEmptyGrades;
  const dutyColumns = buildColumns(exam, warnings, hideEmptyGrades);
  if (dutyColumns.length === 0) {
    warnings.push("양식에 맞는 고사실(예: 1-1, 2-3, 2-기술실)이 없어 감독표를 만들 수 없습니다.");
    return { workbook: wb, warnings };
  }
  const layout: SheetLayout = {
    subjectNames: !!options?.subjectNames,
    spanSecondFloorHall: !!options?.spanSecondFloorHall,
    mergeEmptyCells: !!options?.mergeEmptyCells,
    thickPeriodLines: !!options?.thickPeriodLines,
    highlightSearch: !!options?.highlightSearch,
  };
  for (const date of options?.dates ?? examDays(exam)) {
    const lessons = options?.lessonTeachers ? lessonsOn(exam, date) : [];
    // 수업을 적는 날은 그 학년의 반 열이 더 붙는다 (고사실 경고는 위에서 한 번만 낸다)
    const columns = lessons.length
      ? buildColumns(exam, [], hideEmptyGrades, new Set(lessons.map((l) => l.grade)))
      : dutyColumns;
    buildDateSheet(wb, exam, date, columns, warnings, layout, lessons);
  }
  return { workbook: wb, warnings };
}

/** STEP 15 「감독표 양식 맞춰 내보내기」 — 날짜별 시트 엑셀을 내려받는다. 양식에 맞지 않는 항목은 warnings로 돌려준다. */
export async function exportSupervisionSheetWorkbook(exam: Exam): Promise<{ warnings: string[] }> {
  const { workbook, warnings } = buildSupervisionSheetWorkbook(exam);
  if (workbook.worksheets.length === 0) {
    throw new Error(warnings[0] ?? "내보낼 시험 날짜가 없습니다. STEP 2 시험표와 STEP 8 감독 슬롯을 먼저 만들어 주세요.");
  }
  const buf = await workbook.xlsx.writeBuffer();
  downloadBlob(
    new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `${exam.name || "exam"}_감독시간표.xlsx`,
  );
  return { warnings };
}

/** STEP 15 「파일 내보내기 3」 — 교과명과 시험 없는 학년의 수업 교사를 적은 감독시간표(날짜별 시트)를 내려받는다. */
export async function exportSubjectSupervisionSheetWorkbook(exam: Exam): Promise<{ warnings: string[] }> {
  const { workbook, warnings } = buildSupervisionSheetWorkbook(exam, SUBJECT_SHEET_OPTIONS);
  if (workbook.worksheets.length === 0) {
    throw new Error(warnings[0] ?? "내보낼 시험 날짜가 없습니다. STEP 2 시험표와 STEP 8 감독 슬롯을 먼저 만들어 주세요.");
  }
  const buf = await workbook.xlsx.writeBuffer();
  downloadBlob(
    new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    `${exam.name || "exam"}_감독시간표.xlsx`,
  );
  return { warnings };
}

type DayWorkbook = { date: string; filename: string; workbook: ExcelJS.Workbook; warnings: string[] };

function buildByDay(exam: Exam, options: SupervisionSheetOptions): DayWorkbook[] {
  return examDays(exam).map((date) => {
    const { workbook, warnings } = buildSupervisionSheetWorkbook(exam, { ...options, dates: [date] });
    return { date, filename: `${exam.name || "exam"}_감독시간표_${dayFileLabel(date)}.xlsx`, workbook, warnings };
  });
}

/**
 * 감독시간표(일별) — 시험일마다 엑셀 1개(그날 시트 하나). 양식에 맞지 않는 항목은 warnings로 돌려준다.
 * 시험일 수만큼 파일이 차례로 내려받아진다.
 */
export function buildSupervisionSheetWorkbooksByDay(exam: Exam): DayWorkbook[] {
  return buildByDay(exam, {});
}

/** 「파일 내보내기 3」의 감독시간표(일별) — 날짜별 파일의 시트가 「전체」 파일의 같은 날짜 시트와 같다. */
export function buildSubjectSupervisionSheetWorkbooksByDay(exam: Exam): DayWorkbook[] {
  return buildByDay(exam, SUBJECT_SHEET_OPTIONS);
}

export async function exportSupervisionSheetWorkbooksByDay(
  exam: Exam,
): Promise<{ count: number; warnings: string[] }> {
  return downloadByDay(buildSupervisionSheetWorkbooksByDay(exam));
}

export async function exportSubjectSupervisionSheetWorkbooksByDay(
  exam: Exam,
): Promise<{ count: number; warnings: string[] }> {
  return downloadByDay(buildSubjectSupervisionSheetWorkbooksByDay(exam));
}

async function downloadByDay(built: DayWorkbook[]): Promise<{ count: number; warnings: string[] }> {
  if (built.length === 0) {
    throw new Error("내보낼 시험 날짜가 없습니다. STEP 2 시험표와 STEP 8 감독 슬롯을 먼저 만들어 주세요.");
  }
  const files: Array<{ blob: Blob; filename: string }> = [];
  const warnings = new Set<string>();
  for (const b of built) {
    if (b.workbook.worksheets.length === 0) throw new Error(b.warnings[0] ?? "감독표를 만들 수 없습니다.");
    b.warnings.forEach((w) => warnings.add(w));
    const buf = await b.workbook.xlsx.writeBuffer();
    files.push({
      blob: new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
      filename: b.filename,
    });
  }
  await downloadBlobsSequentially(files);
  return { count: files.length, warnings: [...warnings] };
}

/** 그날 요일의 STEP 6 수업 — 시험이 하나도 없는 학년만 (시험 보는 학년의 시간표는 감독표에 적지 않는다) */
function lessonsOn(exam: Exam, date: string): Lesson[] {
  const weekday = weekdayKo(date);
  const examGrades = new Set(exam.examSlots.filter((s) => s.classes.length > 0).map((s) => s.grade));
  const teacherName = new Map(exam.teachers.map((t) => [t.id, t.name]));
  const byCell = new Map<string, Lesson>();
  for (const row of exam.timetable) {
    const { grade, period } = row;
    const className = String(row.className ?? "").trim();
    if (row.weekday !== weekday || !grade || examGrades.has(grade) || !className) continue;
    // STEP 4에서 지운 교사의 수업은 시간표에 남는다 — 빈 칸으로 두지 않고 표시한다
    const name = teacherName.get(row.teacherId) ?? NO_TEACHER;
    if (period > exam.periodCount) continue;
    const key = `${period}|${grade}|${className}`;
    const lesson = byCell.get(key) ?? { grade, period, className, teachers: [] };
    if (!lesson.teachers.includes(name)) lesson.teachers.push(name);
    byCell.set(key, lesson);
  }
  return [...byCell.values()];
}

function buildColumns(
  exam: Exam,
  warnings: string[],
  hideEmptyGrades: boolean,
  lessonGrades: ReadonlySet<Grade> = new Set(),
): GridColumn[] {
  const cols: GridColumn[] = [];
  let next = FIRST_GRID_COL;
  const hiddenGrades = new Set<Grade>();

  for (const grade of GRADES) {
    const prefix = `${grade}-`;
    const noDuty = hideEmptyGrades && !gradeHasContent(exam, grade);
    if (noDuty) {
      hiddenGrades.add(grade);
      if (!lessonGrades.has(grade)) continue;
    }
    const rooms = exam.rooms.filter((r) => r.name.startsWith(prefix));
    const classRooms = rooms
      .filter((r) => /^\d+$/.test(r.name.slice(prefix.length)))
      .sort((a, b) => Number(a.name.slice(prefix.length)) - Number(b.name.slice(prefix.length)));
    // 수업만 적는 학년은 반 열만 둔다 (특별실·통합교육실에는 적을 것이 없다)
    const specialRooms = (noDuty ? [] : rooms)
      .filter((r) => !/^\d+$/.test(r.name.slice(prefix.length)))
      .sort((a, b) => specialRank(a.name.slice(prefix.length)) - specialRank(b.name.slice(prefix.length)));
    if (classRooms.length + specialRooms.length === 0) continue;

    for (const r of classRooms) {
      cols.push({ grade, kind: "class", label: r.name.slice(prefix.length), roomId: r.id, col: next++ });
    }
    for (const r of specialRooms) {
      cols.push({ grade, kind: "special", label: r.name.slice(prefix.length), roomId: r.id, col: next++ });
    }
    if (!noDuty) cols.push({ grade, kind: "integrated", label: INTEGRATED_LABEL[grade], col: next++ });

    cols
      .filter((c) => c.grade === grade)
      .forEach((c, i) => {
        if (i % 2 === 1) c.fill = COLUMN_PASTELS[((i - 1) / 2) % COLUMN_PASTELS.length];
      });
  }

  const known = new Set(cols.map((c) => c.roomId).filter(Boolean));
  const skipped = exam.rooms
    .filter((r) => !known.has(r.id))
    .filter((r) => {
      const grade = roomNameGrade(r.name);
      return !(grade && hiddenGrades.has(grade));
    })
    .map((r) => r.name);
  if (skipped.length) warnings.push(`양식에 열이 없는 고사실 ${skipped.length}곳: ${skipped.join(", ")}`);
  return cols;
}

/** 고사실 이름 앞의 「학년-」 (buildColumns가 학년 열을 나누는 기준과 같다) */
function roomNameGrade(name: string): Grade | undefined {
  const m = name.match(/^([123])-/);
  return m ? (Number(m[1]) as Grade) : undefined;
}

/** 그 학년에 시험이나 감독 칸이 하나라도 있는지 — 없으면 「파일 내보내기 3」에서 학년 열을 통째로 뺀다 */
function gradeHasContent(exam: Exam, grade: Grade): boolean {
  if (exam.examSlots.some((s) => s.grade === grade && s.classes.length > 0)) return true;
  const roomGrade = new Map(exam.rooms.map((r) => [r.id, roomNameGrade(r.name)]));
  return exam.dutySlots.some((s) => roomGrade.get(s.roomId) === grade);
}

function specialRank(name: string): number {
  const i = SPECIAL_ORDER.indexOf(name);
  return i >= 0 ? i : SPECIAL_ORDER.length;
}

function dutyRole(dutyTypeName: string): Role {
  if (dutyTypeName === "부감독") return "assist";
  if (dutyTypeName === "자습감독") return "study";
  if (dutyTypeName === "복도감독") return "hall";
  return "chief"; // 정감독·특별실감독·기타
}

function gradeInExamRange(exam: Exam, grade: Grade, date: string): boolean {
  const g = exam.gradeSchedule.find((x) => x.grade === grade);
  if (!g || !g.startDate || !g.endDate) return true;
  return date >= g.startDate && date <= g.endDate;
}

function timeLabel(hhmm: string): string {
  const [h, m] = hhmm.split(":");
  return `${Number(h)}:${m}`;
}

function buildDateSheet(
  wb: ExcelJS.Workbook,
  exam: Exam,
  date: string,
  columns: GridColumn[],
  warnings: string[],
  layout: SheetLayout,
  lessons: Lesson[],
) {
  const { subjectNames, spanSecondFloorHall, mergeEmptyCells, thickPeriodLines, highlightSearch } = layout;
  const [, mm, dd] = date.split("-").map(Number);
  const monthDay = `${mm}.${dd}`;
  const ws = wb.addWorksheet(monthDay);

  let unassigned = 0;
  const nameOf = (slot: DutySlot): string => {
    const a = exam.assignments.find((x) => x.dutySlotId === slot.id);
    const t = a && exam.teachers.find((x) => x.id === a.teacherId);
    if (!t) {
      unassigned++;
      return "(미배정)";
    }
    return t.name;
  };

  const dutyTypeName = new Map(exam.dutyTypes.map((d) => [d.id, d.name]));
  const roomNameById = new Map(exam.rooms.map((r) => [r.id, r.name]));
  const slotsToday = exam.dutySlots.filter((s) => s.date === date);
  const examsToday = exam.examSlots.filter((s) => s.date === date);
  const lastPeriod = Math.max(
    0,
    ...slotsToday.map((s) => s.period),
    ...examsToday.map((s) => s.period),
    ...lessons.map((l) => l.period),
  );
  const periods = Array.from({ length: lastPeriod }, (_, i) => i + 1);
  const lastCol = columns[columns.length - 1].col;

  /**
   * AI감독심화버전: 그 교시에 정·부감독이 있는 고사실마다 복도감독이 서는 교실(post)을 규칙대로 찾고,
   * 그 교실에 복도감독 슬롯이 있으면 한 묶음으로 돌려준다.
   * 사이트에서 복도감독 위치를 그 복도가 맡는 시험 고사실로 옮겨 둔 슬롯(예: 1-11 대신 1-10)도 같은 묶음에 넣는다.
   * - cols: 같은 학년에서 이 복도감독이 맡는 시험 고사실 열 (이름을 적고 병합할 열)
   * - refCols: 다른 학년 열 (1-11 복도감독이 함께 맡는 2학년 4층 특별실) — 복도감독이 선 교실 이름(「1-11」)만 적는다
   */
  const examHallGroupsAt = (p: number): ExamHallGroup[] => {
    const chiefRoomIds = new Set<string>();
    for (const s of slotsToday) {
      if (s.period !== p) continue;
      const name = dutyTypeName.get(s.dutyTypeId);
      if (name === "정감독" || name === "부감독") chiefRoomIds.add(s.roomId);
    }
    if (chiefRoomIds.size === 0) return [];
    const grade1HasExam = examsToday.some((e) => e.period === p && e.grade === 1 && e.classes.length > 0);
    const roomsByPost = new Map<string, string[]>();
    for (const roomId of chiefRoomIds) {
      const info = classNumbersForRoomId(roomId);
      if (!info || info.classNums.length !== 1) continue;
      const post = examRoomHallPosts([{ grade: info.grade, classNum: info.classNums[0] }], grade1HasExam)[0];
      if (post) roomsByPost.set(post, [...(roomsByPost.get(post) ?? []), roomId]);
    }
    const hallSlots = slotsToday.filter((s) => s.period === p && dutyTypeName.get(s.dutyTypeId) === "복도감독");
    const claimed = new Set<string>();
    const groups: ExamHallGroup[] = [];
    for (const [post, roomIds] of roomsByPost) {
      // 규칙 위치(post)의 복도감독이 먼저, 그다음 맡는 고사실로 옮겨 둔 복도감독
      const slots = hallSlots
        .filter((s) => !claimed.has(s.id) && (s.roomId === post || roomIds.includes(s.roomId)))
        .sort((a, b) => Number(b.roomId === post) - Number(a.roomId === post));
      if (slots.length === 0) continue;
      const standInfo = classNumbersForRoomId(slots[0].roomId) ?? classNumbersForRoomId(post);
      const examCols = columns.filter((c) => c.roomId && roomIds.includes(c.roomId));
      let cols = examCols.filter((c) => c.grade === standInfo?.grade);
      let refCols = examCols.filter((c) => c.grade !== standInfo?.grade);
      if (cols.length === 0) [cols, refCols] = [refCols, []]; // 1학년 고사실에 정·부가 없으면 4층 칸에 이름을 적는다
      if (cols.length === 0) continue;
      // 「파일 내보내기 3」: 2층 특별실 복도감독 칸을 시험 있는 2층과학실C까지 넓힌다 (사이 2층과학실B도 함께 병합된다)
      const postCol = columns.find((c) => c.roomId === post);
      if (spanSecondFloorHall && postCol?.grade === SECOND_FLOOR_HALL.grade && postCol.label === SECOND_FLOOR_HALL.post) {
        const extra = columns.filter(
          (c) =>
            c.grade === SECOND_FLOOR_HALL.grade &&
            SECOND_FLOOR_HALL.extra.includes(c.label) &&
            !!c.roomId &&
            chiefRoomIds.has(c.roomId) &&
            !cols.includes(c),
        );
        cols = [...cols, ...extra].sort((a, b) => a.col - b.col);
      }
      slots.forEach((s) => claimed.add(s.id));
      const refLabel =
        roomNameById.get(slots[0].roomId) ?? (standInfo ? `${standInfo.grade}-${standInfo.classNums[0]}` : post);
      groups.push({ slots, cols, refCols, refLabel });
    }
    return groups.sort((a, b) => a.cols[0].col - b.cols[0].col);
  };

  // AI감독심화버전: 정·부감독이 있는 고사실의 복도감독은 교시 블록 아래 「복도」 줄에 따로 적는다
  const advanced = dutyDemandFillModeOf(exam) === "aiAdvanced";
  const examHallByPeriod = new Map<number, ExamHallGroup[]>();
  for (const p of periods) {
    if (advanced) examHallByPeriod.set(p, examHallGroupsAt(p));
  }
  const examHallSlotIds = new Set(
    [...examHallByPeriod.values()].flatMap((gs) => gs.flatMap((g) => g.slots.map((s) => s.id))),
  );

  const lessonByCell = new Map(lessons.map((l) => [`${l.period}|${l.grade}|${l.className}`, l.teachers.join(", ")]));
  const unplaced = lessons.filter(
    (l) => !columns.some((c) => c.kind === "class" && c.grade === l.grade && c.label === l.className),
  );
  if (unplaced.length > 0) {
    const names = [...new Set(unplaced.map((l) => `${l.grade}-${l.className}`))].join(", ");
    warnings.push(`${monthDay}: 반 열이 없는 수업 ${unplaced.length}건은 적지 않았습니다 (${names})`);
  }
  const orphaned = lessons.filter((l) => l.teachers.includes(NO_TEACHER)).length;
  if (orphaned > 0) {
    warnings.push(`${monthDay}: 교사 명단에 없는 수업 ${orphaned}건 — 감독표에 "${NO_TEACHER}"으로 표시됩니다`);
  }

  // ── 교시 × 열 내용 계산 ────────────────────────────────────
  const content = new Map<string, CellContent>();
  const key = (p: number, c: GridColumn) => `${p}|${c.col}`;
  for (const p of periods) {
    for (const c of columns) {
      if (c.kind === "integrated" || !c.roomId) continue;
      const roles = new Map<Role, string[]>();
      for (const s of slotsToday) {
        if (s.period !== p || s.roomId !== c.roomId) continue;
        if (examHallSlotIds.has(s.id)) continue; // 「복도」 줄에서 따로 그린다
        const role = dutyRole(dutyTypeName.get(s.dutyTypeId) ?? "");
        roles.set(role, [...(roles.get(role) ?? []), nameOf(s)]);
      }
      const join = (r: Role) => roles.get(r)?.join(", ");
      const info = classNumbersForRoomId(c.roomId);
      const exams = info
        ? examsToday.filter(
            (e) => e.period === p && e.grade === info.grade && e.classes.some((n) => info.classNums.includes(n)),
          )
        : [];

      const lesson = c.kind === "class" ? lessonByCell.get(`${p}|${c.grade}|${c.label}`) : undefined;
      const cell: CellContent = { label: "", group: "" };
      if (join("chief") || join("assist")) {
        cell.chief = join("chief");
        cell.assist = join("assist");
        if (join("study") || join("hall")) {
          warnings.push(`${monthDay} ${p}교시 ${c.grade}-${c.label}: 정/부감독과 자습·복도감독이 겹쳐 정/부만 표시`);
        }
      } else if (join("study")) {
        cell.single = join("study");
      } else if (join("hall")) {
        cell.single = join("hall");
      }
      if (lesson && (cell.chief || cell.assist || cell.single)) {
        warnings.push(`${monthDay} ${p}교시 ${c.grade}-${c.label}: 감독 칸과 수업이 겹쳐 감독만 표시`);
      }

      if (exams.length) cell.group = `exam:${exams.map((e) => e.subject).join(",")}`;
      else if (join("study")) Object.assign(cell, { label: "자습", group: "자습" });
      else if (join("hall")) Object.assign(cell, { label: "복도", group: "복도" });
      else if (lesson && !cell.chief && !cell.assist) {
        Object.assign(cell, { label: "수업", group: LESSON_GROUP, single: lesson, lesson: true });
      } else if (!gradeInExamRange(exam, c.grade, date)) Object.assign(cell, { label: "수업", group: "수업" });
      content.set(key(p, c), cell);
    }

    // 복도감독: 이름은 그 반 칸에 두고, 과목 줄의 "복도"는 반 묶음 전체로 펼친다 (묶음끼리는 병합하지 않는다)
    for (const c of columns) {
      const x = content.get(key(p, c));
      if (c.kind !== "class" || !x?.single || x.label !== "복도") continue;
      const groups = HALL_DUTY_GROUPS[c.grade];
      const gi = groups.findIndex((g) => g.includes(Number(c.label)));
      if (gi < 0) continue;
      const groupKey = `hall:${c.grade}:${gi}`;
      x.group = groupKey;
      for (const m of columns) {
        if (m.grade !== c.grade || m.kind !== "class" || !groups[gi].includes(Number(m.label))) continue;
        const y = content.get(key(p, m));
        if (y && y.group === "") Object.assign(y, { label: "복도", group: groupKey });
      }
    }

    // 통합교육실 열은 같은 학년의 과목 줄(수업·자습, 학년 전체 시험)을 따라간다
    for (const c of columns) {
      if (c.kind !== "integrated") continue;
      const classCells = columns
        .filter((x) => x.grade === c.grade && x.kind === "class")
        .map((x) => content.get(key(p, x)));
      const cell: CellContent = { label: "", group: "" };
      if (!gradeInExamRange(exam, c.grade, date)) {
        Object.assign(cell, { label: "수업", group: "수업" });
      } else if (c.grade === 1 && classCells.some((x) => x?.group === "자습")) {
        // 자습은 1학년 통합교육실에만 표시한다 (2·3학년 통합교육실은 자습을 적지 않는다)
        Object.assign(cell, { label: "자습", group: "자습" });
      } else {
        const exams = new Set(classCells.map((x) => x?.group).filter((g): g is string => !!g?.startsWith("exam:")));
        if (exams.size === 1) cell.group = [...exams][0];
      }
      content.set(key(p, c), cell);
    }
  }

  if (unassigned > 0) warnings.push(`${monthDay}: 미배정 슬롯 ${unassigned}건 — 감독표에 "(미배정)"으로 표시됩니다`);

  // ── 열 너비 ────────────────────────────────────────────
  ws.getColumn(1).width = PERIOD_COL_WIDTH;
  ws.getColumn(2).width = ROLE_COL_WIDTH;
  for (const c of columns) ws.getColumn(c.col).width = GRID_COL_WIDTH;

  // ── 1행 제목 / 2행 학년 / 3행 반 ─────────────────────────
  const title = `${exam.name || "정기시험"} 감독시간표(${monthDay}. ${weekdayKo(date)}요일)`;
  ws.mergeCells(1, 1, 1, lastCol);
  const t = ws.getCell(1, 1);
  t.value = title;
  t.font = { name: FONT, size: 16, bold: true };
  t.alignment = { horizontal: "center", vertical: "middle" };
  ws.getRow(1).height = 27;

  ws.getRow(2).height = 20.1;
  for (const grade of GRADES) {
    const gc = columns.filter((c) => c.grade === grade);
    if (!gc.length) continue;
    ws.mergeCellsWithoutStyle(2, gc[0].col, 2, gc[gc.length - 1].col);
    ws.getCell(2, gc[0].col).value = `${grade}학년`;
    for (const c of gc) {
      const cell = ws.getCell(2, c.col);
      cell.font = { name: FONT, size: 11, bold: true };
      cell.alignment = { horizontal: "center", vertical: "middle" };
    }
  }
  ws.getRow(3).height = Math.max(
    HEADER_ROW_MIN_HEIGHT,
    ...columns.filter((c) => c.kind !== "class").map((c) => [...c.label].length * 16.8),
  );
  for (const c of columns) {
    const cell = ws.getCell(3, c.col);
    cell.value = c.kind === "class" ? Number(c.label) : c.label;
    cell.font = { name: FONT, size: 11, bold: true };
    cell.alignment =
      c.kind === "class"
        ? { vertical: "middle", horizontal: "center" }
        : { vertical: "middle", horizontal: "center", textRotation: "vertical" };
    if (c.fill) cell.fill = solid(c.fill);
  }

  // ── 교시 블록 ──────────────────────────────────────────
  /** 정/부가 위아래 두 칸으로 나뉜 곳 — 둘 사이 선을 점선으로 바꾼다 */
  const splitPairs: Array<{ r2: number; r3: number; col: number }> = [];
  /** 과목 줄에서 색이 들어간 칸(교과목·자습·복도) — 중간 굵기 테두리를 두른다 */
  const labelBoxes: Array<{ r: number; from: number; to: number }> = [];
  /** 교시 블록: top = 과목 줄, bottom = 마지막 이름 줄 (굵은 구분선·이름 검색 강조에 쓴다) */
  const blocks: Array<{ top: number; bottom: number }> = [];
  /** 과목 줄에서 연한 빨강으로 칠한 범위 — 이름 검색 중에는 흰색으로 바꾼다 */
  const shadedLabels: string[] = [];
  /** 수업 교사 이름을 적은 칸 (줄별로 이어진 범위) — 감독 수에서 뺀다 */
  const lessonRuns: Array<{ r: number; from: number; to: number }> = [];
  let row = 4;
  for (const p of periods) {
    const examHall = examHallByPeriod.get(p) ?? [];
    const hasHallRow = examHall.length > 0;
    const r1 = row;
    const r2 = row + 1;
    const r3 = row + 2;
    const r4 = row + 3; // 심화버전 「복도」 줄 (복도감독이 있는 교시에만)
    row += hasHallRow ? 4 : 3;
    blocks.push({ top: r1, bottom: hasHallRow ? r4 : r3 });
    ws.getRow(r1).height = LABEL_ROW_HEIGHT;
    ws.getRow(r2).height = NAME_ROW_HEIGHT;
    ws.getRow(r3).height = NAME_ROW_HEIGHT;
    if (hasHallRow) ws.getRow(r4).height = NAME_ROW_HEIGHT;

    const pt = exam.periodTimes.find((x) => x.period === p);
    const periodText = pt ? `${p}교시\n${timeLabel(pt.start)}~${timeLabel(pt.end)}` : `${p}교시`;
    ws.mergeCellsWithoutStyle(r1, 1, hasHallRow ? r4 : r3, 1);
    const periodCell = ws.getCell(r1, 1);
    periodCell.value = periodText;
    periodCell.font = { name: FONT, size: 12, bold: true };
    periodCell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };

    const twoRowMode = columns.some((c) => {
      const x = content.get(key(p, c));
      return !!(x?.chief || x?.assist);
    });
    if (twoRowMode) {
      splitPairs.push({ r2, r3, col: 2 });
      for (const [r, text] of [[r2, "정"], [r3, "부"]] as const) {
        const c = ws.getCell(r, 2);
        c.value = text;
        c.font = { name: FONT, size: 12, bold: true };
        c.alignment = { horizontal: "center", vertical: "middle" };
      }
    } else {
      ws.mergeCellsWithoutStyle(r2, 2, r3, 2);
      const c = ws.getCell(r2, 2);
      c.value = "정";
      c.font = { name: FONT, size: 12, bold: true };
      c.alignment = { horizontal: "center", vertical: "middle" };
    }

    // 과목 줄: 같은 그룹이 이어지면 학년 안에서 병합 (시험 교과는 글자 없이 병합만, 「파일 내보내기 3」은 교과명을 적는다)
    const contentAt = (c: GridColumn) => content.get(key(p, c));
    const plainGroups = groupLabels(columns, contentAt);
    const namedGroups = subjectNames ? layoutExamLabels(plainGroups, columns, contentAt) : plainGroups;
    // 「파일 내보내기 3」: 과목 줄의 빈 칸은 과목 줄끼리 병합 (교과명 넓히기가 빈 칸을 먼저 쓴 뒤)
    const labelGroups = mergeEmptyCells ? joinEmptyLabelGroups(namedGroups, columns) : namedGroups;

    // 수업 구간(시험 없는 학년)은 이름 칸을 합친 한 덩어리로 둔다 (통합교육실 칸은 따로)
    const classOff = new Set<number>();
    for (const g of labelGroups) {
      if (g.key !== "수업") continue;
      let to = g.to;
      if (columns[to].kind === "integrated") to -= 1;
      if (to < g.from) continue;
      for (let i = g.from; i <= to; i++) classOff.add(i);
      ws.mergeCellsWithoutStyle(r2, columns[g.from].col, r3, columns[to].col);
      if (mergeEmptyCells) paintEmpty(ws, [r2, r3], columns[g.from].col, columns[to].col);
    }

    // 복도감독: 묶음 안에 이름이 하나뿐이면 이름 칸도 묶음 전체로 합쳐 표시한다
    for (const g of labelGroups) {
      if (!g.key.startsWith("hall:") || g.to === g.from) continue;
      const named: CellContent[] = [];
      for (let i = g.from; i <= g.to; i++) {
        const x = content.get(key(p, columns[i]));
        if (x?.chief || x?.assist || x?.single) named.push(x);
      }
      if (named.length !== 1 || !named[0].single) continue;
      for (let i = g.from; i <= g.to; i++) classOff.add(i);
      ws.mergeCellsWithoutStyle(r2, columns[g.from].col, r3, columns[g.to].col);
      setNameCell(ws, r2, columns[g.from].col, named[0].single);
    }

    // 「파일 내보내기 3」: 감독이 없는 빈 칸은 정/부 두 줄을 한 번에, 이어진 열끼리 병합하고 빈 칸 음영을 칠한다
    if (mergeEmptyCells) {
      const empty = columns
        .map((_, ci) => ci)
        .filter((ci) => {
          if (classOff.has(ci)) return false;
          const x = content.get(key(p, columns[ci]));
          return !(x?.chief || x?.assist || x?.single);
        });
      for (const [from, to] of runsWithinGrade(columns, empty)) {
        ws.mergeCellsWithoutStyle(r2, columns[from].col, r3, columns[to].col);
        setNameCell(ws, r2, columns[from].col, undefined);
        paintEmpty(ws, [r2, r3], columns[from].col, columns[to].col);
        for (let i = from; i <= to; i++) classOff.add(i);
      }
    }

    for (const [ci, c] of columns.entries()) {
      if (classOff.has(ci)) continue;
      const x = content.get(key(p, c)) ?? { label: "", group: "" };
      if (twoRowMode && !x.single && c.kind !== "integrated") {
        splitPairs.push({ r2, r3, col: c.col });
        setNameCell(ws, r2, c.col, x.chief, c.fill);
        setNameCell(ws, r3, c.col, x.assist, c.fill);
      } else {
        ws.mergeCellsWithoutStyle(r2, c.col, r3, c.col);
        // 수업 교사 이름 칸은 「수업」 칸과 같은 색 (감독 칸과 구분)
        const fill = x.lesson && mergeEmptyCells ? EMPTY_FILL : c.fill;
        setNameCell(ws, r2, c.col, x.single, fill);
        setNameCell(ws, r3, c.col, undefined, fill);
        if (x.lesson) {
          const run = lessonRuns[lessonRuns.length - 1];
          if (run && run.r === r2 && run.to === c.col - 1) run.to = c.col;
          else lessonRuns.push({ r: r2, from: c.col, to: c.col });
        }
      }
    }

    // 심화버전 「복도」 줄: 복도감독이 맡는 시험 고사실 열을 병합해 이름을 적는다
    if (hasHallRow) {
      const labelCell = ws.getCell(r4, 2);
      labelCell.value = "복도";
      labelCell.font = { name: FONT, size: 12, bold: true };
      labelCell.alignment = { horizontal: "center", vertical: "middle", textRotation: "vertical" };

      const covered = new Set<number>();
      const place = (cols: GridColumn[], text: string) => {
        const first = cols[0].col;
        const last = cols[cols.length - 1].col;
        if (last > first) ws.mergeCellsWithoutStyle(r4, first, r4, last);
        for (let cc = first; cc <= last; cc++) covered.add(cc);
        setNameCell(ws, r4, first, text);
      };
      for (const g of examHall) {
        place(g.cols, g.slots.map(nameOf).join(", "));
        if (g.refCols.length > 0) place(g.refCols, g.refLabel);
      }
      const open = columns.map((_, ci) => ci).filter((ci) => !covered.has(columns[ci].col));
      if (mergeEmptyCells) {
        // 「파일 내보내기 3」: 「복도」 줄의 빈 칸은 「복도」 줄끼리 병합하고 빈 칸 음영을 칠한다
        for (const [from, to] of runsWithinGrade(columns, open)) {
          if (to > from) ws.mergeCellsWithoutStyle(r4, columns[from].col, r4, columns[to].col);
          setNameCell(ws, r4, columns[from].col, undefined);
          paintEmpty(ws, [r4], columns[from].col, columns[to].col);
        }
      } else {
        for (const ci of open) setNameCell(ws, r4, columns[ci].col, undefined, columns[ci].fill);
      }
    }

    // 과목 줄: 교과목=남색, 자습·복도=초록 (흰색 글자, 중간 굵기 테두리). 수업·빈 칸은 색 없음.
    for (const g of labelGroups) {
      if (g.to > g.from) ws.mergeCellsWithoutStyle(r1, columns[g.from].col, r1, columns[g.to].col);
      const fill = labelFill(g.key);
      for (let i = g.from; i <= g.to; i++) {
        const cell = ws.getCell(r1, columns[i].col);
        if (i === g.from) cell.value = g.text || undefined;
        cell.font = { name: FONT, size: 12, bold: true, ...(fill ? { color: { argb: WHITE } } : {}) };
        cell.alignment = { horizontal: "center", vertical: "middle", shrinkToFit: true };
        if (fill) cell.fill = solid(fill);
      }
      if (fill) labelBoxes.push({ r: r1, from: columns[g.from].col, to: columns[g.to].col });
      // 「파일 내보내기 3」: 과목 줄의 빈 칸과 「수업」 칸도 빈 칸 음영 (테두리는 보통 선 그대로)
      else if (mergeEmptyCells && (isEmptyLabelGroup(g) || g.key === "수업" || g.key === LESSON_GROUP)) {
        paintEmpty(ws, [r1], columns[g.from].col, columns[g.to].col);
        shadedLabels.push(`${letter(columns[g.from].col)}${r1}:${letter(columns[g.to].col)}${r1}`);
      }
    }
  }

  // ── 이름별 감독 횟수 조회 (BK:BL) ─────────────────────────
  const lastRow = row - 1;
  const bk = lastCol + 3;
  for (let c = lastCol + 1; c <= bk + 1; c++) ws.getColumn(c).width = SIDE_COL_WIDTH;
  const range = `$C$2:$${letter(lastCol)}$${lastRow}`;
  const countIn = (ref: string) => `COUNTIF(${ref},"*"&$${letter(bk)}$6&"*")`;
  // 감독 수: 표 전체에서 센 뒤 수업 교사 이름 칸에 걸린 수는 뺀다
  const lessonCounts = lessonRuns
    .map((x) => `-${countIn(`$${letter(x.from)}$${x.r}:$${letter(x.to)}$${x.r}`)}`)
    .join("");
  const lookup: Array<[number, number, ExcelJS.CellValue]> = [
    [5, bk, "이름"],
    [5, bk + 1, "감독 수"],
    [6, bk, null],
    [6, bk + 1, { formula: `IF($${letter(bk)}$6="","",${countIn(range)}${lessonCounts})` }],
  ];
  for (const [r, c, v] of lookup) {
    const cell = ws.getCell(r, c);
    cell.value = v;
    cell.font = { name: FONT, size: 12, bold: true };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.border = BOX;
  }

  // 「파일 내보내기 3」: 검색 칸(감독 수 조회와 같은 칸)에 이름을 적으면 그 이름의 감독 칸과 수업 교사 칸만 연한 빨강,
  // 나머지 이름 칸·빈 칸·「수업」 칸은 흰색
  if (highlightSearch) {
    const search = `$${letter(bk)}$6`;
    // 우선순위는 시트 전체에서 겹치면 안 된다 — 겹치면 엑셀이 다시 매기면서 흰색 규칙이 이름 강조를 이긴다
    let priority = 1;
    const paintWhenSearching = (formula: string, argb: string) => ({
      type: "expression" as const,
      priority: priority++,
      formulae: [formula],
      style: { fill: solidBoth(argb) },
    });
    for (const { top, bottom } of blocks) {
      const first = `${letter(FIRST_GRID_COL)}${top + 1}`; // 과목 줄 아래 이름 줄부터
      ws.addConditionalFormatting({
        ref: `${first}:${letter(lastCol)}${bottom}`,
        rules: [
          paintWhenSearching(`AND(${search}<>"",ISNUMBER(SEARCH(${search},${first})))`, EMPTY_FILL),
          paintWhenSearching(`${search}<>""`, WHITE),
        ],
      });
    }
    if (shadedLabels.length > 0) {
      ws.addConditionalFormatting({
        ref: shadedLabels.join(" "),
        rules: [paintWhenSearching(`${search}<>""`, WHITE)],
      });
    }
  }

  // ── 테두리 (아래로 갈수록 우선) ─────────────────────────────
  // 이웃한 두 칸이 같은 선을 공유하므로 양쪽 칸에 같은 두께를 지정한다.
  type Side = "top" | "left" | "bottom" | "right";
  const setSide = (r: number, c: number, side: Side, border: ExcelJS.Border) => {
    if (r < 1 || c < 1 || r > lastRow || c > lastCol) return;
    const cell = ws.getCell(r, c);
    cell.border = { ...cell.border, [side]: border };
  };

  // 1) 기본: 모든 칸 얇은 선
  for (let r = 2; r <= lastRow; r++) {
    for (let c = 1; c <= lastCol; c++) ws.getCell(r, c).border = BOX;
  }
  // 2) 정/부 위아래 두 칸 사이: 점선
  for (const { r2, r3, col } of splitPairs) {
    setSide(r2, col, "bottom", DOTTED);
    setSide(r3, col, "top", DOTTED);
  }
  // 3) 과목 줄 색칠 칸(교과목·자습·복도): 중간 굵기 테두리
  for (const { r, from, to } of labelBoxes) {
    for (let c = from; c <= to; c++) {
      setSide(r, c, "top", MEDIUM);
      setSide(r - 1, c, "bottom", MEDIUM);
      setSide(r, c, "bottom", MEDIUM);
      setSide(r + 1, c, "top", MEDIUM);
    }
    setSide(r, from, "left", MEDIUM);
    setSide(r, from - 1, "right", MEDIUM);
    setSide(r, to, "right", MEDIUM);
    setSide(r, to + 1, "left", MEDIUM);
  }
  // 4) 교시 칸(A)과 정/부 칸(B) 사이: 중간 굵기
  for (let r = 2; r <= lastRow; r++) {
    setSide(r, 1, "right", MEDIUM);
    setSide(r, 2, "left", MEDIUM);
  }
  setSide(2, 2, "top", MEDIUM);
  setSide(lastRow, 2, "bottom", MEDIUM);
  // 5) 학년별 바깥 테두리: 가장 굵은 선 (학년 머리글 줄부터 마지막 줄까지)
  for (const grade of GRADES) {
    const gc = columns.filter((c) => c.grade === grade);
    if (gc.length === 0) continue;
    const first = gc[0].col;
    const last = gc[gc.length - 1].col;
    for (let r = 2; r <= lastRow; r++) {
      setSide(r, first, "left", THICK);
      setSide(r, first - 1, "right", THICK);
      setSide(r, last, "right", THICK);
      setSide(r, last + 1, "left", THICK);
    }
    for (let c = first; c <= last; c++) {
      setSide(2, c, "top", THICK);
      setSide(lastRow, c, "bottom", THICK);
    }
  }

  // 6) 「파일 내보내기 3」: 교시 블록 사이(머리글 아래·맨 아래 포함)는 가장 굵은 선
  if (thickPeriodLines) {
    for (const { top, bottom } of blocks) {
      for (let c = 1; c <= lastCol; c++) {
        setSide(top, c, "top", THICK);
        setSide(top - 1, c, "bottom", THICK);
        setSide(bottom, c, "bottom", THICK);
        setSide(bottom + 1, c, "top", THICK);
      }
    }
  }

  // ── 인쇄·보기 설정 ───────────────────────────────────────
  ws.pageSetup = {
    orientation: "landscape",
    paperSize: 9,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 1,
    printArea: `A1:${letter(lastCol)}${lastRow}`,
    margins: { left: 0.25, right: 0.25, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 },
  };
  ws.views = [{ state: "frozen", xSplit: 1, ySplit: 3, zoomScale: 85 }];
}

type LabelGroup = { from: number; to: number; key: string; text: string };

/** 과목 줄 한 칸(열 너비 3.25 ≈ 23px)의 폭과 글자 양옆 여백 */
const LABEL_COL_PX = 23;
const LABEL_PAD_PX = 6;

/** 맑은 고딕 12pt 굵게 기준 대략적인 글자 폭(px) — 한글 등 16, 영문·숫자 9, 공백·문장부호 5 */
function labelTextPx(text: string): number {
  let w = 0;
  for (const ch of text) {
    if (/\s/.test(ch)) w += 5;
    else if (/[0-9A-Za-z]/.test(ch)) w += 9;
    else if (/[\x21-\x7e·]/.test(ch)) w += 5;
    else w += 16;
  }
  return w;
}

function labelColsNeeded(text: string): number {
  return Math.ceil((labelTextPx(text) + LABEL_PAD_PX) / LABEL_COL_PX);
}

/** 빈 칸 사이에 두고 떨어진 같은 교과 쌍을 합칠지 모두 따져 볼 최대 쌍 수 (2^6 = 64가지) */
const MAX_JOIN_PAIRS = 6;

/**
 * 「파일 내보내기 3」 과목 줄 — 시험 칸에 교과명을 적는다 (흰색 굵은 글씨, 같은 교과의 이웃 고사실은 이미 병합되어 있다).
 * - 교과명이 칸보다 길면 같은 학년 안에서 양옆의 빈 칸(시험·감독·글자가 없는 반·특별실 열)을
 *   오른쪽·왼쪽 번갈아 하나씩 붙여 병합한다. 다른 시험 칸, 자습·복도·수업 칸, 통합교육실 열은 붙이지 않는다.
 *   그래도 좁으면 글자가 칸에 맞춰 줄어든다 (shrinkToFit).
 * - 같은 교과가 빈 칸을 사이에 두고 나뉘어 있으면(예: 2층음악실A · 4층음악실B·4층정보실) 사이 빈 칸까지
 *   하나로 합치는 경우와 따로 두는 경우를 모두 따져, 교과명이 칸에 다 들어가고 → 시험 없는 칸을 덜 칠하고
 *   → 교과명을 덜 반복하는 쪽을 고른다.
 * - 통합교육실 열만으로 된 칸은 같은 학년 시험을 따라 색만 칠한 칸이라 교과명을 적지 않는다.
 */
function layoutExamLabels(
  groups: LabelGroup[],
  columns: GridColumn[],
  contentOf: (c: GridColumn) => CellContent | undefined,
): LabelGroup[] {
  const isEmptyCol = (i: number, grade: Grade): boolean => {
    const c = columns[i];
    if (!c || c.grade !== grade || c.kind === "integrated") return false;
    const x = contentOf(c);
    return !x || (!x.group && !x.label && !x.chief && !x.assist && !x.single);
  };
  const isLabelGroup = (g: LabelGroup) =>
    g.key.startsWith("exam:") && !columns.slice(g.from, g.to + 1).every((c) => c.kind === "integrated");
  const isEmptyGroup = (g: LabelGroup | undefined, grade: Grade): g is LabelGroup =>
    !!g && g.key === "" && g.from === g.to && isEmptyCol(g.from, grade);

  // 같은 교과인데 빈 칸만 사이에 두고 떨어진 두 칸
  const pairs: Array<[number, number]> = [];
  groups.forEach((g, i) => {
    if (!isLabelGroup(g)) return;
    const grade = columns[g.from].grade;
    let j = i + 1;
    while (isEmptyGroup(groups[j], grade)) j++;
    const h = groups[j];
    if (j > i + 1 && h && h.key === g.key && isLabelGroup(h) && columns[h.from].grade === grade) pairs.push([i, j]);
  });

  const widen = (input: LabelGroup[]): LabelGroup[] => {
    const out = input.map((g) => ({ ...g }));
    for (let gi = 0; gi < out.length; gi++) {
      const g = out[gi];
      if (!isLabelGroup(g)) continue;
      g.text = g.key.slice("exam:".length).split(",").join(", ");
      const grade = columns[g.from].grade;
      const need = labelColsNeeded(g.text);
      let rightFirst = true;
      while (g.to - g.from + 1 < need) {
        const takeRight = () => {
          if (!isEmptyGroup(out[gi + 1], grade)) return false;
          g.to = out[gi + 1].to;
          out.splice(gi + 1, 1);
          return true;
        };
        const takeLeft = () => {
          if (!isEmptyGroup(out[gi - 1], grade)) return false;
          g.from = out[gi - 1].from;
          out.splice(gi - 1, 1);
          gi -= 1;
          return true;
        };
        const took = rightFirst ? takeRight() || takeLeft() : takeLeft() || takeRight();
        if (!took) break;
        rightFirst = !rightFirst;
      }
    }
    return out;
  };

  const usable = pairs.slice(0, MAX_JOIN_PAIRS);
  let best: { groups: LabelGroup[]; score: number } | null = null;
  for (let mask = 0; mask < 1 << usable.length; mask++) {
    const joinTo = new Map<number, number>();
    usable.forEach(([i, j], k) => {
      if (mask & (1 << k)) joinTo.set(i, j);
    });
    const merged: LabelGroup[] = [];
    for (let i = 0; i < groups.length; i++) {
      const g = { ...groups[i] };
      let k = i;
      while (joinTo.has(k)) {
        k = joinTo.get(k)!;
        g.to = groups[k].to;
      }
      merged.push(g);
      i = k;
    }
    const laid = widen(merged);
    // 점수: 칸에 다 안 들어가는 교과명(1000) > 시험 없는데 칠해지는 칸(10) > 교과명 개수(1)
    let score = 0;
    for (const g of laid) {
      if (!isLabelGroup(g)) continue;
      if (g.to - g.from + 1 < labelColsNeeded(g.text)) score += 1000;
      for (let c = g.from; c <= g.to; c++) {
        if (!(contentOf(columns[c])?.group ?? "").startsWith("exam:")) score += 10;
      }
      score += 1;
    }
    if (!best || score < best.score) best = { groups: laid, score };
  }
  return best ? best.groups : groups;
}

/** 열 인덱스 목록(오름차순)을 같은 학년 안에서 이어진 구간 [from, to]로 나눈다 */
function runsWithinGrade(columns: GridColumn[], indexes: number[]): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  for (const i of indexes) {
    const last = runs[runs.length - 1];
    if (last && last[1] === i - 1 && columns[i].grade === columns[last[1]].grade) last[1] = i;
    else runs.push([i, i]);
  }
  return runs;
}

/** 과목 줄에서 글자·색이 없는 빈 그룹 */
function isEmptyLabelGroup(g: LabelGroup): boolean {
  return g.key === "" && !g.text;
}

/** 「파일 내보내기 3」 빈 칸 음영 — 병합 범위의 모든 칸에 칠한다 */
function paintEmpty(ws: ExcelJS.Worksheet, rows: number[], fromCol: number, toCol: number) {
  for (const r of rows) for (let c = fromCol; c <= toCol; c++) ws.getCell(r, c).fill = solid(EMPTY_FILL);
}

/** 과목 줄에서 글자·색이 없는 빈 그룹이 이어지면(같은 학년 안) 하나로 합친다 */
function joinEmptyLabelGroups(groups: LabelGroup[], columns: GridColumn[]): LabelGroup[] {
  const out: LabelGroup[] = [];
  for (const g of groups) {
    const prev = out[out.length - 1];
    if (
      prev &&
      isEmptyLabelGroup(prev) &&
      isEmptyLabelGroup(g) &&
      prev.to + 1 === g.from &&
      columns[prev.to].grade === columns[g.from].grade
    ) {
      prev.to = g.to;
    } else {
      out.push({ ...g });
    }
  }
  return out;
}

/** 같은 학년에서 그룹 값이 같고 비어 있지 않은 이웃 열을 묶는다. */
function groupLabels(
  columns: GridColumn[],
  contentOf: (c: GridColumn) => CellContent | undefined,
): LabelGroup[] {
  const groups: LabelGroup[] = [];
  columns.forEach((c, i) => {
    const x = contentOf(c);
    const groupKey = x?.group ?? "";
    const prev = groups[groups.length - 1];
    if (prev && groupKey !== "" && groupKey === prev.key && columns[i - 1].grade === c.grade) {
      prev.to = i;
    } else {
      groups.push({ from: i, to: i, key: groupKey, text: x?.label ?? "" });
    }
  });
  return groups;
}

function setNameCell(
  ws: ExcelJS.Worksheet,
  r: number,
  c: number,
  value: string | undefined,
  fill?: string,
) {
  const cell = ws.getCell(r, c);
  if (value) cell.value = value;
  cell.font = { name: FONT, size: 12, bold: true };
  cell.alignment = { horizontal: "center", vertical: "middle", textRotation: "vertical" };
  if (fill) cell.fill = solid(fill);
}

/** 과목 줄 그룹의 색 — 교과목=진한 남색, 자습·복도=진한 초록, 수업·빈 칸=없음 */
function labelFill(groupKey: string): string | undefined {
  if (groupKey.startsWith("exam:")) return LABEL_FILL_SUBJECT;
  if (groupKey === "자습" || groupKey === "복도" || groupKey.startsWith("hall:")) return LABEL_FILL_DUTY;
  return undefined;
}

function solid(argb: string): ExcelJS.Fill {
  return { type: "pattern", pattern: "solid", fgColor: { argb } };
}

/** 조건부 서식용 채우기 — 엑셀은 조건부 서식의 단색 채우기를 bgColor로 읽는다 */
function solidBoth(argb: string): ExcelJS.Fill {
  return { type: "pattern", pattern: "solid", fgColor: { argb }, bgColor: { argb } };
}

function letter(n: number): string {
  let s = "";
  let x = n;
  while (x > 0) {
    const m = (x - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}
