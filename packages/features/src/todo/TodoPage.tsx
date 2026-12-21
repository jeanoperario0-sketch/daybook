import { FeaturePlaceholder } from '../shared/FeaturePlaceholder';
import { todoModule } from './module';

export default function TodoPage() {
  return (
    <FeaturePlaceholder
      title={todoModule.title}
      summary={todoModule.summary}
      icon={todoModule.icon}
      upcoming={[
        'Add tasks and tick them off',
        'Give a task a due date',
        'See what is overdue at a glance',
      ]}
    />
  );
}
