// Public like the attendance post: the employee identifies with their ID number. Phones first.
export default function ReceptionLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="min-h-dvh bg-background p-3 text-light">{children}</div>;
}
