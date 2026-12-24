"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";

/** The staff menu: always there on a computer, behind a Menu button on a phone. */
export function StaffSidebar({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();

  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <div className="md:hidden fixed top-0 inset-x-0 h-14 z-30 bg-white border-b border-gray-100 flex items-center gap-3 px-3">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls="staff-menu"
          aria-label={open ? "Close menu" : "Open menu"}
          className="w-10 h-10 flex items-center justify-center rounded-lg text-gray-700 hover:bg-gray-100"
        >
          {open ? <X size={20} /> : <Menu size={20} />}
        </button>
        <p className="text-sm font-bold text-gray-900">GNS Associates</p>
      </div>
      {open && <div className="md:hidden fixed inset-0 z-30 bg-black/40" onClick={() => setOpen(false)} />}
      <aside
        id="staff-menu"
        className={`${open ? "flex" : "hidden"} md:flex w-60 bg-white border-r border-gray-100 flex-col fixed top-0 bottom-0 left-0 z-40 md:z-20`}
      >
        {children}
      </aside>
    </>
  );
}
