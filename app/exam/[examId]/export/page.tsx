"use client";

import * as React from "react";
import { useExam } from "@/lib/store/selectors";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StepNavButtons } from "@/components/wizard/WizardFrame";
import { FileSpreadsheet, FileJson } from "lucide-react";
import { exportTeacherGridWorkbook, exportTeacherGridWorkbooksByDay } from "@/lib/io/teacherGridExcel";
import {
  exportSubjectSupervisionSheetWorkbook,
  exportSubjectSupervisionSheetWorkbooksByDay,
  exportSupervisionSheetWorkbook,
  exportSupervisionSheetWorkbooksByDay,
} from "@/lib/io/supervisionSheetExcel";
import { examDays } from "@/lib/io/dayExport";
import { exportExamJson } from "@/lib/io/json";
import { SupervisionSheetPreview } from "@/components/export/SupervisionSheetPreview";
import { toast } from "@/components/ui/use-toast";

function ExportCard({
  title,
  description,
  label,
  icon,
  onClick,
  disabled,
}: {
  title: string;
  description: React.ReactNode;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Card className="flex flex-col">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="mt-auto">
        <Button onClick={onClick} disabled={disabled} className="w-full">
          {icon} {label}
        </Button>
      </CardContent>
    </Card>
  );
}

export default function ExportPage() {
  const exam = useExam();
  const [busy, setBusy] = React.useState(false);

  if (!exam) return null;

  const days = examDays(exam);
  const dayCount = days.length;
  const sheetIcon = <FileSpreadsheet className="h-4 w-4" />;

  const failToast = (title: string, err: unknown) =>
    toast({ title, description: err instanceof Error ? err.message : String(err), variant: "destructive" });

  const warningText = (warnings: string[]) =>
    warnings.length > 0 ? `양식에 맞지 않는 항목 ${warnings.length}건 — 미리보기 아래 목록을 확인하세요.` : undefined;

  // 「파일 내보내기 3」의 경고는 미리보기 목록(내보내기 1)에 없을 수 있어 알림에 내용을 직접 적는다
  const subjectWarningText = (warnings: string[]) =>
    warnings.length > 1 ? `${warnings[0]} 외 ${warnings.length - 1}건` : warnings[0];

  const exportSheet = async () => {
    try {
      const { warnings } = await exportSupervisionSheetWorkbook(exam);
      toast({
        title: "감독시간표(전체) 엑셀을 다운로드했습니다.",
        description: warningText(warnings),
        variant: "success",
      });
    } catch (err) {
      failToast("감독시간표(전체) 내보내기 실패", err);
    }
  };

  const exportSummary = async () => {
    try {
      await exportTeacherGridWorkbook(exam, { filenameSuffix: "감독누계" });
      toast({ title: "감독누계(전체) 엑셀을 다운로드했습니다.", variant: "success" });
    } catch (err) {
      failToast("감독누계(전체) 내보내기 실패", err);
    }
  };

  const exportJson = () => {
    exportExamJson(exam);
    toast({ title: "JSON 파일을 저장했습니다.", variant: "success" });
  };

  const exportSubjectSheet = async () => {
    try {
      const { warnings } = await exportSubjectSupervisionSheetWorkbook(exam);
      toast({
        title: "감독시간표(전체) 엑셀을 다운로드했습니다.",
        description: subjectWarningText(warnings),
        variant: "success",
      });
    } catch (err) {
      failToast("감독시간표(전체) 내보내기 실패", err);
    }
  };

  const exportSubjectSheetByDay = async () => {
    setBusy(true);
    try {
      const { count, warnings } = await exportSubjectSupervisionSheetWorkbooksByDay(exam);
      toast({
        title: `감독시간표(일별) ${count}개 파일을 다운로드했습니다.`,
        description: subjectWarningText(warnings),
        variant: "success",
      });
    } catch (err) {
      failToast("감독시간표(일별) 내보내기 실패", err);
    } finally {
      setBusy(false);
    }
  };

  const exportSheetByDay = async () => {
    setBusy(true);
    try {
      const { count, warnings } = await exportSupervisionSheetWorkbooksByDay(exam);
      toast({
        title: `감독시간표(일별) ${count}개 파일을 다운로드했습니다.`,
        description: warningText(warnings),
        variant: "success",
      });
    } catch (err) {
      failToast("감독시간표(일별) 내보내기 실패", err);
    } finally {
      setBusy(false);
    }
  };

  const exportSummaryByDay = async () => {
    setBusy(true);
    try {
      const { count } = await exportTeacherGridWorkbooksByDay(exam);
      toast({ title: `감독누계(일별) ${count}개 파일을 다운로드했습니다.`, variant: "success" });
    } catch (err) {
      failToast("감독누계(일별) 내보내기 실패", err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-5xl space-y-6">
      <header>
        <h1 className="text-2xl font-bold">STEP 15 — 출력</h1>
        <p className="text-sm text-muted-foreground">
          학교 양식 감독표 엑셀(전체·일별·교과목명), 감독누계 엑셀(전체·일별), JSON으로 결과를 내보낼 수 있습니다.
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">파일 내보내기 1 · 전체</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <ExportCard
            title="감독시간표(전체)"
            description="날짜별 시트 · 학교 감독표 양식"
            label="감독시간표(전체) 내보내기"
            icon={sheetIcon}
            onClick={exportSheet}
          />
          <ExportCard
            title="감독누계(전체)"
            description={
              <>
                교사별 감독 횟수·누계
                <br />
                (STEP 12 엑셀과 같은 파일)
              </>
            }
            label="감독누계(전체) 내보내기"
            icon={sheetIcon}
            onClick={exportSummary}
          />
          <ExportCard
            title="JSON"
            description="백업 · 다른 컴퓨터에서 불러오기"
            label="JSON 내보내기"
            icon={<FileJson className="h-4 w-4" />}
            onClick={exportJson}
          />
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">파일 내보내기 2 · 일별</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <ExportCard
            title="감독시간표(일별)"
            description={
              <>
                시험일마다 엑셀 1개씩
                <br />({dayCount}개 파일)
              </>
            }
            label="감독시간표(일별) 내보내기"
            icon={sheetIcon}
            onClick={exportSheetByDay}
            disabled={busy || dayCount === 0}
          />
          <ExportCard
            title="감독누계(일별)"
            description={
              <>
                시험일마다 그날까지의 누계 (화요일 = 월 + 화)
                <br />({dayCount}개 파일)
              </>
            }
            label="감독누계(일별) 내보내기"
            icon={sheetIcon}
            onClick={exportSummaryByDay}
            disabled={busy || dayCount === 0}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          일별 내보내기는 시험일 수만큼 파일이 차례로 내려받아집니다. 브라우저가 「여러 파일 다운로드」 허용을 물으면 허용해 주세요.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">파일 내보내기 3 · 2학기 2회 정기시험(3학년 시험X)</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <ExportCard
            title="감독시간표(전체)"
            description={
              <>
                날짜별 시트 · 시험 교과명 표시
                <br />
                3학년은 수업 있는 날 반별 수업 교사 표시
              </>
            }
            label="감독시간표(전체) 내보내기"
            icon={sheetIcon}
            onClick={exportSubjectSheet}
          />
          <ExportCard
            title="감독시간표(일별)"
            description={
              <>
                「전체」와 같은 양식, 시험일마다 엑셀 1개씩
                <br />({dayCount}개 파일)
              </>
            }
            label="감독시간표(일별) 내보내기"
            icon={sheetIcon}
            onClick={exportSubjectSheetByDay}
            disabled={busy || dayCount === 0}
          />
          <ExportCard
            title="감독누계(일별)"
            description={
              <>
                시험일마다 그날까지의 누계 (화요일 = 월 + 화)
                <br />({dayCount}개 파일 · 내보내기 2와 같은 파일)
              </>
            }
            label="감독누계(일별) 내보내기"
            icon={sheetIcon}
            onClick={exportSummaryByDay}
            disabled={busy || dayCount === 0}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          감독시간표는 교과명을 흰색 굵은 글씨로 적습니다. 교과명이 칸보다 길면 같은 학년의 옆 빈 칸까지 병합해 적습니다 (다른 시험·자습·복도 칸은 넘지 않음).
          2층 특별실 복도감독은 2층음악실A부터 시험 있는 2층과학실C까지 한 칸으로 적습니다. 빈 칸은 과목 줄·정/부
          줄(위아래 함께)·복도 줄을 각각 따로 병합하고, 빈 칸과 수업 칸은 연한 빨강(빨강, 강조 2, 40% 더 밝게)으로 칠합니다.
          시험이 없는 3학년은 STEP 6 시간표에 수업이 있는 날 1~13반 열을 두고 수업 교사 이름을 적습니다. 이 이름 칸은 감독 칸처럼
          흰색과 열 음영을 번갈아 칠하며, 감독 수에 세지 않습니다.
          교시 사이는 굵은 선으로 나눕니다. 표 오른쪽 「이름」 칸에 이름을 적으면 그 이름의 감독 칸과 3학년 수업 칸만
          연한 빨강으로 표시되고 다른 이름 칸·빈 칸·수업 칸은 흰색이 됩니다. 이름을 지우면 원래대로 돌아옵니다.
        </p>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>미리보기 (감독표 양식)</CardTitle>
          <CardDescription>
            「파일 내보내기 1」의 「감독시간표(전체)」로 받는 엑셀과 같은 모양입니다. 날짜 탭으로 바꿔 볼 수 있습니다.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SupervisionSheetPreview exam={exam} />
        </CardContent>
      </Card>

      <StepNavButtons currentPath="export" />
    </div>
  );
}
