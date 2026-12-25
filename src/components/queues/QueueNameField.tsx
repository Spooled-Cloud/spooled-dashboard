import { forwardRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queuesAPI } from '@/lib/api/queues';
import { queryKeys } from '@/lib/query-client';
import { Input } from '@/components/ui/input';

type QueueNameFieldProps = Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange'> & {
  id: string;
  value: string;
  onChange: (name: string) => void;
};

/** A queue name to pick or to type: a new name is fine, the queue is created on first use. */
export const QueueNameField = forwardRef<HTMLInputElement, QueueNameFieldProps>(
  ({ id, value, onChange, ...props }, ref) => {
    const { data } = useQuery({
      queryKey: queryKeys.queues.list(),
      queryFn: ({ signal }) => queuesAPI.list({ signal }),
    });
    return (
      <>
        <Input
          {...props}
          ref={ref}
          id={id}
          list={`${id}-options`}
          placeholder="Select or type a queue name"
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <datalist id={`${id}-options`}>
          {data?.queues.map((q) => (
            <option key={q.name} value={q.name}>
              {q.paused ? 'paused' : undefined}
            </option>
          ))}
        </datalist>
      </>
    );
  }
);
QueueNameField.displayName = 'QueueNameField';
