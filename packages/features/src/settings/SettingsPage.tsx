import { FeaturePlaceholder } from '../shared/FeaturePlaceholder';
import { settingsModule } from './module';

export default function SettingsPage() {
  return (
    <FeaturePlaceholder
      title={settingsModule.title}
      summary={settingsModule.summary}
      icon={settingsModule.icon}
      upcoming={[
        'Choose light or dark appearance',
        'Set a PIN to lock the app',
        'Export or back up your data',
      ]}
    />
  );
}
