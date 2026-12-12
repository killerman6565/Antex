export type DeliveryRoll = {
  idx: number;
  type: string;
  supplierRollNo: string;
  lot: string;
  metres: number;
  kg: string;
  width: string;
  gsm: string;
  price: number;
  state: "EXPECTED" | "ARRIVED" | "MISSING";
  actualMetres: number | null;
  rollId: string;
  storageLoc: string;
  shade: string;
};

export type DeliveryExtra = {
  type: string;
  lot: string;
  supplierRollNo: string;
  metres: number;
  rollId: string;
  storageLoc: string;
  shade: string;
};

export type Delivery = {
  id: number;
  ref: string;
  supplier: string;
  dn: string;
  po: string;
  expectedDate: string;
  customer: string;
  status: "EXPECTED" | "RECEIVED" | "CANCELLED";
  rolls: DeliveryRoll[];
  extras: DeliveryExtra[];
  createdBy: string;
  createdAt: string;
  receivedAt?: string;
  receivedBy?: string;
  discCount?: number;
  qcShade?: string;
  signed?: boolean;
  cancelReason?: string;
};
