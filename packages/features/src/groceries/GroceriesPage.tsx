import { FeaturePlaceholder } from '../shared/FeaturePlaceholder';
import { groceriesModule } from './module';

export default function GroceriesPage() {
  return (
    <FeaturePlaceholder
      title={groceriesModule.title}
      summary={groceriesModule.summary}
      icon={groceriesModule.icon}
      upcoming={[
        'Keep one running shopping list',
        'Check items off as you shop',
        'Reuse the items you buy often',
      ]}
    />
  );
}
