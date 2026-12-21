import { ShoppingBasket } from 'lucide-react';
import type { FeatureModule } from '../shared/feature-module';

export const groceriesModule: FeatureModule = {
  id: 'groceries',
  path: '/groceries',
  title: 'Groceries',
  summary: 'Your shopping list, ready when you reach the store.',
  icon: ShoppingBasket,
  group: 'lists',
  mobileTab: false,
  loadPage: () => import('./GroceriesHomePage'),
  pages: [{ path: ':listId', loadPage: () => import('./GroceryListPage') }],
};
