import { FeaturePlaceholder } from '../shared/FeaturePlaceholder';
import { calendarModule } from './module';

export default function CalendarPage() {
  return (
    <FeaturePlaceholder
      title={calendarModule.title}
      summary={calendarModule.summary}
      icon={calendarModule.icon}
      upcoming={[
        'See entries, tasks and events by date',
        'Switch between week and month views',
        'Jump to any day',
      ]}
    />
  );
}
