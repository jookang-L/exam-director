import type { Exam, Teacher } from "@/lib/types";

export function isNutritionTeacher(t: Teacher): boolean {
  return t.roleType === "영양교사";
}

/** C9: 영양교사가 맡을 수 있는 감독 종류 (앞쪽을 먼저 쓴다) */
export const NUTRITION_DUTY_NAMES = ["부감독", "복도감독"] as const;
/** C9: 영양교사가 감독하는 교시 */
export const NUTRITION_PERIOD = 2;
/** 화면·메시지용: "부감독·복도감독" */
export const NUTRITION_DUTY_LABEL = NUTRITION_DUTY_NAMES.join("·");

export function isNutritionDutyName(name: string | undefined): boolean {
  return name != null && (NUTRITION_DUTY_NAMES as readonly string[]).includes(name);
}

/** 시험에 있는 영양교사 감독 종류 id, NUTRITION_DUTY_NAMES 순서대로 */
export function nutritionDutyTypeIds(exam: Exam): string[] {
  return NUTRITION_DUTY_NAMES.flatMap((name) => {
    const id = exam.dutyTypes.find((d) => d.name === name)?.id;
    return id ? [id] : [];
  });
}

export function examDates(exam: Exam): string[] {
  return Array.from(new Set(exam.dutySlots.map((s) => s.date))).sort();
}

/** 영양교사별 배정일: 전체 시험일을 순서대로 2일씩 나눔 (A→1~2일, B→3~4일 …) */
export function nutritionTeacherSchedule(exam: Exam): Map<string, string[]> {
  const dates = examDates(exam);
  const teachers = exam.teachers.filter(isNutritionTeacher);
  const schedule = new Map<string, string[]>();
  let dateIdx = 0;

  for (const teacher of teachers) {
    const days: string[] = [];
    for (let d = 0; d < 2 && dateIdx < dates.length; d++) {
      days.push(dates[dateIdx]);
      dateIdx++;
    }
    if (days.length > 0) schedule.set(teacher.id, days);
  }

  return schedule;
}

export function nutritionTeacherDates(exam: Exam, teacherId: string): string[] {
  return nutritionTeacherSchedule(exam).get(teacherId) ?? [];
}
