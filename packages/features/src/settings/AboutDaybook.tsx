import { Card } from '@daybook/ui';
import { useServices, type AboutInfo } from '../shared/services-context';

const runtimeLabel: Record<AboutInfo['runtime'], string> = {
  android: 'Android app',
  'installed-web-app': 'Installed web app',
  browser: 'Web browser',
};

/** Version details, as ledger lines: what to quote when asking for help or checking an update. */
export function AboutDaybook() {
  const { about } = useServices();
  const lines: [string, string][] = [
    ['Version', about.version],
    ['Build', String(about.build)],
    ['Data format', `Schema ${about.schemaVersion}`],
    ['Running as', runtimeLabel[about.runtime]],
  ];

  return (
    <>
      <h2 className="mt-10 mb-3 font-mono text-xs tracking-widest text-muted-foreground uppercase">
        About
      </h2>
      <Card>
        <dl className="divide-y">
          {lines.map(([label, value]) => (
            <div key={label} className="flex items-baseline justify-between gap-4 px-5 py-3">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="font-mono text-sm tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="border-t px-5 py-4 text-sm text-muted-foreground">
          Daybook keeps everything on this device. Updates keep your entries: when a new version
          uses a newer data format, Daybook upgrades your data in place the next time you unlock.
        </p>
      </Card>
    </>
  );
}
