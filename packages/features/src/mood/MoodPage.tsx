import { FeaturePlaceholder } from '../shared/FeaturePlaceholder';
import { moodModule } from './module';

export default function MoodPage() {
  return (
    <FeaturePlaceholder
      title={moodModule.title}
      summary={moodModule.summary}
      icon={moodModule.icon}
      upcoming={[
        'Log your mood in a tap',
        'Add a note about why',
        'See how your mood changes over weeks',
      ]}
    />
  );
}
