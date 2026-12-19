export interface InitialCategory {
  categoryName: string;
  description: string;
  imageUrl: string;
}

export const INITIAL_CATEGORIES: readonly InitialCategory[] = [
  {
    categoryName: "Fruits",
    description: "Fresh seasonal fruits and everyday fruit favorites.",
    imageUrl:
      "https://images.unsplash.com/photo-1610832958506-aa56368176cf?auto=format&fit=crop&w=800&h=600&q=80",
  },
  {
    categoryName: "Vegetables",
    description: "Fresh vegetables for everyday cooking and healthy meals.",
    imageUrl:
      "https://images.unsplash.com/photo-1597362925123-77861d3fbac7?auto=format&fit=crop&w=800&h=600&q=80",
  },
  {
    categoryName: "Dairy & Eggs",
    description: "Milk, butter, cheese, yogurt, and eggs.",
    imageUrl:
      "https://images.unsplash.com/photo-1628088062854-d1870b4553da?auto=format&fit=crop&w=800&h=600&q=80",
  },
  {
    categoryName: "Meat & Fish",
    description: "Fresh meat, poultry, and fish selections.",
    imageUrl:
      "https://images.unsplash.com/photo-1607623814075-e51df1bdc82f?auto=format&fit=crop&w=800&h=600&q=80",
  },
  {
    categoryName: "Bakery",
    description: "Bread, buns, cakes, and freshly baked treats.",
    imageUrl:
      "https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=800&h=600&q=80",
  },
  {
    categoryName: "Beverages",
    description: "Juices, soft drinks, tea, coffee, and water.",
    imageUrl:
      "https://images.unsplash.com/photo-1600271886742-f049cd451bba?auto=format&fit=crop&w=800&h=600&q=80",
  },
  {
    categoryName: "Snacks",
    description: "Chips, biscuits, nuts, and other quick snacks.",
    imageUrl:
      "https://images.unsplash.com/photo-1599490659213-e2b9527bd087?auto=format&fit=crop&w=800&h=600&q=80",
  },
  {
    categoryName: "Rice, Grains & Pulses",
    description: "Rice, wheat, lentils, beans, and other pantry staples.",
    imageUrl:
      "https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=800&h=600&q=80",
  },
  {
    categoryName: "Cooking Essentials",
    description: "Cooking oil, spices, salt, sugar, and everyday kitchen staples.",
    imageUrl:
      "https://images.unsplash.com/photo-1596040033229-a9821ebd058d?auto=format&fit=crop&w=800&h=600&q=80",
  },
  {
    categoryName: "Household Essentials",
    description: "Cleaning supplies, paper goods, and everyday home necessities.",
    imageUrl:
      "https://images.unsplash.com/photo-1563453392212-326f5e854473?auto=format&fit=crop&w=800&h=600&q=80",
  },
];
