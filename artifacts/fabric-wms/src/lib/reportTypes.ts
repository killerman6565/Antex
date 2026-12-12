export type ReportFabric = {
  type: string;
  onHandRolls: number;
  onHandMetres: number;
  minimum: number;
  low: boolean;
  oldestDays: number;
  received: number;
  issued: number;
  returned: number;
  remnants: number;
  writtenOff: number;
};

export type OpenJob = {
  jobNo: string;
  orderNo: string;
  customer: string;
  product: string;
  units: number;
  deliveryDate: string;
  issuedMetres: number;
  fabrics: string[];
  daysOut: number;
};

export type ExpectedDelivery = {
  ref: string;
  supplier: string;
  dn: string;
  expectedDate: string;
  customer: string;
  rolls: number;
  metres: number;
};

export type WeeklyReport = {
  period: { from: string; to: string; days: number };
  totals: { received: number; issued: number; returned: number; remnants: number; writtenOff: number; onHandRolls: number; onHandMetres: number };
  fabrics: ReportFabric[];
  jobs: { withCutting: OpenJob[]; notIssued: number; issuedInPeriod: number; closedInPeriod: number; unaccountedMetres: number };
  deliveries: { expected: ExpectedDelivery[]; receivedInPeriod: number; missingRolls: number; extraRolls: number };
  housekeeping: { rollsWithoutBin: number; rollsInReceiving: number; agedRolls: number; agedMetres: number };
  stocktake: { date: string; rollsCounted: number; net: number; absolute: number; rollsWithVariance: number } | null;
};

export type TvData = {
  fabrics: { type: string; rolls: number; metres: number; oldestDays: number; minimum: number; low: boolean }[];
  jobs: { withCutting: OpenJob[]; notIssued: number };
  deliveries: ExpectedDelivery[];
  generatedAt: string;
};
