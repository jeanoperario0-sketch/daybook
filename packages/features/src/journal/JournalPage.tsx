import { FeaturePlaceholder } from '../shared/FeaturePlaceholder';
import { journalModule } from './module';

export default function JournalPage() {
  return (
    <FeaturePlaceholder
      title={journalModule.title}
      summary={journalModule.summary}
      icon={journalModule.icon}
      upcoming={[
        'Write a dated entry for any day',
        'Look back through past entries',
        'Keep entries private behind a PIN',
      ]}
    />
  );
}
