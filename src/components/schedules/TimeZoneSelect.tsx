import { memo, useMemo } from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const COMMON = [
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
  'America/Chicago',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Asia/Tokyo',
  'Asia/Shanghai',
  'Australia/Sydney',
];

/** Every IANA zone the browser knows: UTC, the user's own, the common ones, then the rest. */
function timeZoneOptions(): string[] {
  const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const all =
    typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  return [...new Set(['UTC', ...(own ? [own] : []), ...COMMON, ...all])];
}

/** Memoized: more than 400 options, which must not render again with every key typed elsewhere. */
export const TimeZoneSelect = memo(function TimeZoneSelect({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (timeZone: string) => void;
  disabled: boolean;
}) {
  const zones = useMemo(timeZoneOptions, []);
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger id="timezone" aria-describedby="timezone-help">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {zones.map((zone) => (
          <SelectItem key={zone} value={zone}>
            {zone}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
});
