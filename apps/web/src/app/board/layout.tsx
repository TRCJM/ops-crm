import { StaffShell } from "@/components/StaffShell";

export default function BoardLayout({ children }: { children: React.ReactNode }) {
  return <StaffShell>{children}</StaffShell>;
}
