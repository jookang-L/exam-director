import type { Grade } from "@/lib/types";
import {
  classNumberFromSpecialName,
  classNumberToRoomId,
  specialClassLabel,
} from "@/lib/roomClassMap";

/**
 * 복도감독 위치 규칙 (STEP 3 감독 수요 자동 채우기).
 *
 * - 자습 교시: 복도감독 O 와 AI감독심화버전이 같이 쓴다 (SELF_STUDY_HALL_POSTS).
 * - 시험 고사실: AI감독심화버전에서만 쓴다. 정·부감독이 있는 고사실마다 복도감독이 서야 한다
 *   (EXAM_ROOM_HALL_RULES, 4층 특별실은 examRoomHallPosts 에서 따로 처리).
 */

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

type SelfStudyHallPost = {
  /** 복도감독이 서는 교실(반 번호) */
  post: number;
  /** 그 복도감독이 맡는 반 */
  classes: readonly number[];
};

/** 자습 교시에 복도감독이 서는 교실과 맡는 반 (엑셀 감독표의 복도 묶음과 같다) */
export const SELF_STUDY_HALL_POSTS: Record<Grade, readonly SelfStudyHallPost[]> = {
  1: [
    { post: 2, classes: [1, 2, 3] },
    { post: 5, classes: [4, 5, 6] },
    { post: 7, classes: [7, 8, 9] },
    { post: 11, classes: [10, 11] },
    { post: 13, classes: [12, 13] },
  ],
  2: [
    { post: 2, classes: [1, 2, 3] },
    { post: 5, classes: [4, 5, 6] },
    { post: 7, classes: [7, 8, 9] },
    { post: 11, classes: [10, 11, 12] },
    { post: 13, classes: [13, 14, 15] },
  ],
  3: [
    { post: 3, classes: [1, 2, 3, 4] },
    { post: 6, classes: [5, 6, 7] },
    { post: 8, classes: [8, 9] },
    { post: 10, classes: [10, 11] },
    { post: 12, classes: [12, 13] },
  ],
};

/**
 * AI감독심화버전 자습 교시 복도감독: 맡는 반 중 시험이 없는 반이 하나라도 있는 복도만 둔다.
 * 시험이 전혀 없으면 복도감독 O 와 똑같이 5곳이 모두 선다.
 */
export function selfStudyHallPostsFor(
  grade: Grade,
  hasExam: (classNum: number) => boolean,
): number[] {
  return SELF_STUDY_HALL_POSTS[grade]
    .filter((g) => g.classes.some((c) => !hasExam(c)))
    .map((g) => g.post);
}

type ExamHallRule = {
  /** 이 복도감독이 맡는 시험반(일반 반 번호) */
  classes?: readonly number[];
  /** 이 복도감독이 맡는 특별실 이름 */
  specials?: readonly string[];
  /** 복도감독이 서는 교실 — 반 번호 또는 특별실 이름 */
  post: number | string;
};

/**
 * 시험이 있는 고사실(정·부감독이 있는 곳)의 복도감독.
 * 표에 없는 고사실(2학년 2층과학실C·기술실, 3학년 전체)은 복도감독을 넣지 않는다.
 */
export const EXAM_ROOM_HALL_RULES: Record<Grade, readonly ExamHallRule[]> = {
  1: [
    { classes: range(1, 3), post: 2 },
    { classes: range(4, 9), post: 6 },
    { classes: range(10, 13), post: 11 },
  ],
  2: [
    { classes: range(1, 3), post: 2 },
    { classes: range(4, 9), post: 6 },
    { classes: range(10, 15), post: 12 },
    { specials: ["2층과학실A", "2층과학실B", "2층음악실A"], post: "2층과학실A" },
  ],
  3: [],
};

/** 4층 특별실 (2학년 시험표). 1학년 시험이 같은 교시에 있으면 1-11 복도감독이 함께 맡는다. */
const FLOOR4_GRADE: Grade = 2;
const FLOOR4_SPECIALS: readonly string[] = ["4층정보실", "4층음악실B"];
/** 1학년 시험이 같은 교시에 있을 때 4층까지 함께 맡는 1학년 복도감독 교실 */
const FLOOR4_SHARED_GRADE1_POST = 11;
/** 1학년 시험이 없을 때 4층 복도감독이 서는 특별실 */
const FLOOR4_ALONE_POST = "4층정보실";

function postRoomId(grade: Grade, post: number | string): string {
  if (typeof post === "number") return classNumberToRoomId(grade, post);
  const classNum = classNumberFromSpecialName(grade, post);
  return classNum === undefined ? `r${grade}-${post}` : classNumberToRoomId(grade, classNum);
}

export type ExamRoomRef = { grade: Grade; classNum: number };

function ruleCovers(grade: Grade, rule: ExamHallRule, classNum: number): boolean {
  if (rule.classes?.includes(classNum)) return true;
  if (rule.specials) {
    const label = specialClassLabel(grade, classNum);
    if (label !== undefined && rule.specials.includes(label)) return true;
  }
  return false;
}

/**
 * 정·부감독이 배정된 고사실 목록 → 복도감독이 서야 하는 교실(roomId) 목록.
 * 같은 복도감독이 맡는 고사실이 여럿이어도 1명만 둔다.
 */
export function examRoomHallPosts(
  examRooms: readonly ExamRoomRef[],
  grade1HasExam: boolean,
): string[] {
  const posts = new Set<string>();
  let floor4 = false;
  for (const { grade, classNum } of examRooms) {
    if (grade === FLOOR4_GRADE) {
      const label = specialClassLabel(grade, classNum);
      if (label !== undefined && FLOOR4_SPECIALS.includes(label)) {
        floor4 = true;
        continue;
      }
    }
    const rule = EXAM_ROOM_HALL_RULES[grade].find((r) => ruleCovers(grade, r, classNum));
    if (rule) posts.add(postRoomId(grade, rule.post));
  }
  if (floor4) {
    posts.add(
      grade1HasExam
        ? postRoomId(1, FLOOR4_SHARED_GRADE1_POST)
        : postRoomId(FLOOR4_GRADE, FLOOR4_ALONE_POST),
    );
  }
  return [...posts];
}

/** AI감독심화버전이 시험 고사실 복도감독을 세울 수 있는 모든 교실 (roomId) */
export const ADVANCED_HALL_POST_ROOM_IDS: ReadonlySet<string> = new Set([
  ...([1, 2, 3] as const).flatMap((grade) =>
    EXAM_ROOM_HALL_RULES[grade].map((r) => postRoomId(grade, r.post)),
  ),
  postRoomId(1, FLOOR4_SHARED_GRADE1_POST),
  postRoomId(FLOOR4_GRADE, FLOOR4_ALONE_POST),
]);
