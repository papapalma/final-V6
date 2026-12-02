import { useState } from 'react';
import {
  ChevronDown,
  Download,
  FileDown,
  FileSpreadsheet,
  FileText,
  Printer,
} from 'lucide-react';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import type { SectionExportFormat } from '../../utils/reportSectionExport';

export interface SectionExportMenuProps {
  sectionLabel: string;
  filterSummary?: string;
  disabled?: boolean;
  onExport: (format: SectionExportFormat) => void;
  onPrint: () => void;
}

export default function SectionExportMenu({
  sectionLabel,
  filterSummary,
  disabled = false,
  onExport,
  onPrint,
}: SectionExportMenuProps) {
  const [open, setOpen] = useState(false);

  const handlePrint = () => {
    setOpen(false);
    // Let Radix menu portal finish unmounting before browser print capture
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => onPrint());
      });
    } else {
      setTimeout(() => onPrint(), 0);
    }
  };

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          aria-label={`Download ${sectionLabel}`}
          className="report-action-btn min-h-[44px] sm:min-h-9 py-2 px-3.5 gap-1.5 shrink-0 text-xs sm:text-sm"
        >
          <Download className="size-3.5 sm:size-4" aria-hidden="true" />
          <span>Download</span>
          <ChevronDown className="size-3.5 opacity-70" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="space-y-0.5 py-2 px-3">
          <p className="text-xs font-semibold text-foreground leading-snug">{sectionLabel}</p>
          {filterSummary && (
            <p className="text-[11px] font-normal text-muted-foreground truncate">
              {filterSummary}
            </p>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => onExport('pdf')}
          className="cursor-pointer py-2 px-3 gap-2 text-sm"
        >
          <FileText className="size-4 text-primary" aria-hidden="true" />
          <span>Export PDF</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => onExport('excel')}
          className="cursor-pointer py-2 px-3 gap-2 text-sm"
        >
          <FileSpreadsheet className="size-4 text-emerald-600" aria-hidden="true" />
          <span>Export Excel</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => onExport('csv')}
          className="cursor-pointer py-2 px-3 gap-2 text-sm"
        >
          <FileDown className="size-4 text-muted-foreground" aria-hidden="true" />
          <span>Export CSV</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={handlePrint}
          className="cursor-pointer py-2 px-3 gap-2 text-sm"
        >
          <Printer className="size-4 text-muted-foreground" aria-hidden="true" />
          <span>Print</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
