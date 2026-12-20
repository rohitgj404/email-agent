export const UPDATE_TYPES = ["applied", "interview", "assessment", "offer", "rejected", "follow_up"] as const;

export type UpdateType = (typeof UPDATE_TYPES)[number];

export const TYPE_LABEL: Record<UpdateType, string> = {
  applied: "Applied",
  interview: "Interview",
  assessment: "Assessment",
  offer: "Offer",
  rejected: "Rejected",
  follow_up: "Reply",
};

export type UpdateView = {
  id: string;
  type: UpdateType;
  typeLabel: string;
  summary: string;
  nextSteps: string | null;
  subject: string;
  sender: string;
  receivedLabel: string;
  receivedFull: string;
  gmailLink: string | null;
};

export type CompanyView = {
  id: string;
  name: string;
  role: string | null;
  location: string | null;
  status: UpdateType;
  statusLabel: string;
  updatesCount: number;
  updates: UpdateView[];
};

export type DashboardData = {
  email: string;
  lastScanLabel: string | null;
  lastScanFound: number;
  cronReady: boolean;
  companies: CompanyView[];
};
