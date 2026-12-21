import { FeaturePlaceholder } from '../shared/FeaturePlaceholder';
import { goalsModule } from './module';

export default function GoalsPage() {
  return (
    <FeaturePlaceholder
      title={goalsModule.title}
      summary={goalsModule.summary}
      icon={goalsModule.icon}
      upcoming={[
        'Set a goal with a target date',
        'Break it into steps',
        'Track how far you have come',
      ]}
    />
  );
}
