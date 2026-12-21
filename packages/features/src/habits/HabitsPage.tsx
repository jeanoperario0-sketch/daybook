import { FeaturePlaceholder } from '../shared/FeaturePlaceholder';
import { habitsModule } from './module';

export default function HabitsPage() {
  return (
    <FeaturePlaceholder
      title={habitsModule.title}
      summary={habitsModule.summary}
      icon={habitsModule.icon}
      upcoming={[
        'Set the habits you want to build',
        'Mark each day you keep one',
        'Watch your streaks grow',
      ]}
    />
  );
}
