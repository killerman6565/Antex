import { QMS_ENABLED } from "@/lib/features";
import { useReasonCodes } from "@/modules/om/components/qms/qmsApi";
import type { Config } from "./calc";
import { defectTypesOf } from "./losses";

// One list of defect names. Where the quality system is on, it is the reason codes kept in Settings, Quality (the same list the
// inspections, non-conformances and the daily quality log use), so a defect counted at the end of a shift has the same name as one
// raised on an inspection. Where it is off, it is the list in the robot's own Settings, or the built-in starter list.
//
// The choice is made once, when the file loads, so the same hooks run on every render.
const fromQms = (cfg: Config | null): string[] => {
  const codes = useReasonCodes();
  return codes.length ? codes : defectTypesOf(cfg);
};
const fromConfig = (cfg: Config | null): string[] => defectTypesOf(cfg);

export const useDefectTypes: (cfg: Config | null) => string[] = QMS_ENABLED ? fromQms : fromConfig;
/** True when the list is kept in the quality settings, so the robot's own editor is not shown. */
export const DEFECTS_FROM_QMS = QMS_ENABLED;
