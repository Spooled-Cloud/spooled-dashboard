import * as React from 'react';
import { cn } from '@/lib/utils/cn';
import { motion, AnimatePresence } from 'framer-motion';
import { Skeleton } from './skeleton';
import { EmptyState } from './empty-state';
import { InlineError } from './inline-error';
import { Button } from './button';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Copy, Check } from 'lucide-react';
import { toast } from 'sonner';
import { copyText } from '@/lib/utils/clipboard';

// Re-export base table components
export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
} from './table';

interface DataTableContainerProps {
  children: React.ReactNode;
  className?: string;
}

export function DataTableContainer({ children, className }: DataTableContainerProps) {
  return (
    <div className={cn('overflow-hidden rounded-lg border bg-card shadow-xs', className)}>
      {children}
    </div>
  );
}

interface DataTableProps {
  children: React.ReactNode;
  className?: string;
  /** Enable sticky header */
  stickyHeader?: boolean;
}

export function DataTable({ children, className, stickyHeader = true }: DataTableProps) {
  return (
    <div className={cn('relative w-full overflow-auto', stickyHeader && 'max-h-[600px]')}>
      <table className={cn('w-full caption-bottom text-sm', className)}>{children}</table>
    </div>
  );
}

interface DataTableHeaderProps {
  children: React.ReactNode;
  className?: string;
  sticky?: boolean;
}

export function DataTableHeader({ children, className, sticky = true }: DataTableHeaderProps) {
  return (
    <thead
      className={cn('border-b [&_tr]:border-b', sticky && 'sticky top-0 z-10 bg-card', className)}
    >
      {children}
    </thead>
  );
}

interface DataTableHeadProps extends React.ThHTMLAttributes<HTMLTableCellElement> {
  className?: string;
  /** Alignment */
  align?: 'left' | 'center' | 'right';
  /** Sortable column */
  sortable?: boolean;
  /** Current sort direction */
  sortDirection?: 'asc' | 'desc' | null;
  /** Sort callback */
  onSort?: () => void;
}

export function DataTableHead({
  children,
  className,
  align = 'left',
  sortable,
  sortDirection,
  onSort,
  ...props
}: DataTableHeadProps) {
  const alignmentClasses = {
    left: 'text-left',
    center: 'text-center',
    right: 'text-right',
  };

  return (
    <th
      className={cn(
        'h-10 px-4 text-xs font-medium text-muted-foreground',
        alignmentClasses[align],
        sortable && 'cursor-pointer select-none hover:text-foreground',
        className
      )}
      onClick={sortable ? onSort : undefined}
      {...props}
    >
      {children}
      {sortable && sortDirection && (
        <span className="ml-1">{sortDirection === 'asc' ? '↑' : '↓'}</span>
      )}
    </th>
  );
}

interface DataTableRowProps extends React.HTMLAttributes<HTMLTableRowElement> {
  className?: string;
  /** Highlight row */
  highlighted?: boolean;
  /** Clickable row */
  clickable?: boolean;
}

export function DataTableRow({
  children,
  className,
  highlighted,
  clickable,
  ...props
}: DataTableRowProps) {
  return (
    <tr
      className={cn(
        'border-b transition-colors [tbody_&]:hover:bg-muted/50',
        clickable && 'cursor-pointer',
        highlighted ? '' : '',
        className
      )}
      {...props}
    >
      {children}
    </tr>
  );
}

interface DataTableCellProps extends React.TdHTMLAttributes<HTMLTableCellElement> {
  className?: string;
  /** Alignment */
  align?: 'left' | 'center' | 'right';
  /** Monospace font */
  mono?: boolean;
  /** Muted text color */
  muted?: boolean;
}

export function DataTableCell({
  children,
  className,
  align = 'left',
  mono,
  muted,
  ...props
}: DataTableCellProps) {
  const alignmentClasses = {
    left: 'text-left',
    center: 'text-center',
    right: 'text-right',
  };

  return (
    <td
      className={cn(
        'px-4 py-2 align-middle',
        alignmentClasses[align],
        mono && 'font-mono text-xs',
        muted && 'text-muted-foreground',
        className
      )}
      {...props}
    >
      {children}
    </td>
  );
}

interface DataTableLoadingProps {
  rows?: number;
  columns?: number;
}

export function DataTableLoading({ rows = 5, columns = 5 }: DataTableLoadingProps) {
  return (
    <div className="stack-y-3 p-4">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex gap-4">
          {Array.from({ length: columns }).map((_, j) => (
            <Skeleton key={j} className={cn('h-10', j === 0 ? 'w-32' : 'flex-1')} />
          ))}
        </div>
      ))}
    </div>
  );
}

interface DataTableEmptyProps {
  title?: string;
  description?: string;
  action?: React.ReactNode;
  hasFilters?: boolean;
  onClearFilters?: () => void;
}

export function DataTableEmpty({
  title = 'No results found',
  description,
  action,
  hasFilters,
  onClearFilters,
}: DataTableEmptyProps) {
  return (
    <EmptyState
      title={title}
      description={
        description ||
        (hasFilters ? 'Try adjusting your filters' : 'Get started by creating your first item')
      }
      variant={hasFilters ? 'filter' : 'empty'}
      action={action}
      secondaryAction={
        hasFilters && onClearFilters ? (
          <Button variant="ghost" size="sm" onClick={onClearFilters}>
            Clear filters
          </Button>
        ) : undefined
      }
      compact
    />
  );
}

interface DataTableErrorProps {
  error: Error | string | unknown;
  onRetry?: () => void;
  isRetrying?: boolean;
}

export function DataTableError({ error, onRetry, isRetrying }: DataTableErrorProps) {
  return (
    <InlineError
      title="Failed to load data"
      error={error}
      onRetry={onRetry}
      isRetrying={isRetrying}
      compact
    />
  );
}

interface PaginationProps {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  className?: string;
  showFirstLast?: boolean;
  /**
   * False when `totalItems` and `totalPages` are only floors derived from the rows read (a
   * filtered view with no exact count). Neither is printed then, and Next follows `hasMore`.
   * Defaults to true.
   */
  totalExact?: boolean;
  /** Whether another page follows; only used when `totalExact` is false. */
  hasMore?: boolean;
  /** Rows on this page; only used when `totalExact` is false, for the end of "Showing 1–25". */
  itemCount?: number;
}

export function DataTablePagination({
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
  className,
  showFirstLast = false,
  totalExact = true,
  hasMore = false,
  itemCount,
}: PaginationProps) {
  const startItem = (currentPage - 1) * pageSize + 1;
  const endItem = Math.min(currentPage * pageSize, totalItems);
  const lastShown = itemCount !== undefined ? startItem + Math.max(itemCount, 1) - 1 : endItem;
  const canGoNext = totalExact ? currentPage < totalPages : hasMore;

  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3',
        className
      )}
    >
      {totalExact ? (
        <p className="text-sm text-muted-foreground">
          Showing <span className="font-medium">{startItem}</span> to{' '}
          <span className="font-medium">{endItem}</span> of{' '}
          <span className="font-medium">{totalItems}</span> results
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">{`Showing ${startItem}–${lastShown}`}</p>
      )}
      <div className="flex items-center gap-1">
        {showFirstLast && (
          <Button
            variant="outline"
            size="icon"
            className="h-8 w-8"
            onClick={() => onPageChange(1)}
            aria-label="First page"
            disabled={currentPage === 1}
          >
            <ChevronsLeft className="h-4 w-4" />
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage === 1}
        >
          <ChevronLeft className="mr-1 h-4 w-4" />
          Previous
        </Button>
        <div className="mx-2 text-sm text-muted-foreground">
          {totalExact ? `Page ${currentPage} of ${totalPages}` : `Page ${currentPage}`}
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={!canGoNext}
        >
          Next
          <ChevronRight className="ml-1 h-4 w-4" />
        </Button>
        {showFirstLast && totalExact && (
          <Button
            variant="outline"
            size="icon"
            className="h-8 w-8"
            onClick={() => onPageChange(totalPages)}
            aria-label="Last page"
            disabled={currentPage >= totalPages}
          >
            <ChevronsRight className="h-4 w-4" />
          </Button>
        )}
      </div>
    </div>
  );
}

interface CopyButtonProps {
  value: string;
  className?: string;
}

export function CopyButton({ value, className }: CopyButtonProps) {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();

    if (await copyText(value)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      setCopied(false);
      toast.error('Could not copy to the clipboard', {
        description: 'Select the text and copy it manually.',
      });
    }
  };

  return (
    <button
      onClick={handleCopy}
      className={cn(
        'inline-flex items-center justify-center rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground',
        className
      )}
      title="Copy to clipboard"
      aria-label={copied ? 'Copied' : 'Copy to clipboard'}
    >
      <AnimatePresence mode="wait">
        {copied ? (
          <motion.span
            key="check"
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            exit={{ scale: 0 }}
          >
            <Check className="h-3.5 w-3.5 text-success" />
          </motion.span>
        ) : (
          <motion.span key="copy" initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }}>
            <Copy className="h-3.5 w-3.5" />
          </motion.span>
        )}
      </AnimatePresence>
    </button>
  );
}
