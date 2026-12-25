import "dotenv/config";
import crypto from "crypto";
import mongoose from "mongoose";
import { Branch } from "../models/Branch.model";
import { Restaurant } from "../models/Restaurant.model";
import { Item } from "../models/item.model";
import { Menu } from "../models/menu.model";
import { InventoryItem } from "../models/Inventory.model";
import { PrepItem } from "../models/PrepItmes.model";
import { Recipe } from "../models/Recipe.model";
import { Category } from "../models/category.model";
import {
  getUnitFamily,
  convertUnit,
  areUnitsCompatible,
} from "../utils/unitConversion";

// 1. Inventory items needed for the menu & recipes
// If missing -> create. If existing & <= lowStockThreshold * 1.5 -> restock to targetQty.
const INVENTORY_DATA = [
  { name: "Amul Butter", unit: "cube", defaultQty: 30, lowStockThreshold: 10, targetQty: 30, costPerUnit: 30 },
  { name: "Amul Cheese Cube", unit: "cube", defaultQty: 50, lowStockThreshold: 15, targetQty: 50, costPerUnit: 16 },
  { name: "Full Cream Milk", unit: "ltr", defaultQty: 25, lowStockThreshold: 5, targetQty: 25, costPerUnit: 66 },
  { name: "Honey Mustard Dip", unit: "ltr", defaultQty: 10, lowStockThreshold: 4, targetQty: 10, costPerUnit: 320 },
  { name: "Liquid Cheese Sauce", unit: "ltr", defaultQty: 10, lowStockThreshold: 3, targetQty: 10, costPerUnit: 380 },
  { name: "Maggi Noodles", unit: "packet", defaultQty: 100, lowStockThreshold: 20, targetQty: 100, costPerUnit: 14 },
  { name: "Mozzarella Cheese", unit: "kg", defaultQty: 15, lowStockThreshold: 4, targetQty: 15, costPerUnit: 420 },
  { name: "Olive Oil", unit: "ltr", defaultQty: 10, lowStockThreshold: 2, targetQty: 10, costPerUnit: 650 },
  { name: "Oregano Seasoning", unit: "gm", defaultQty: 500, lowStockThreshold: 100, targetQty: 500, costPerUnit: 1.2 },
  { name: "Pizza Base (Large)", unit: "pcs", defaultQty: 25, lowStockThreshold: 10, targetQty: 25, costPerUnit: 40 },
  { name: "Pizza Base (Medium)", unit: "pcs", defaultQty: 40, lowStockThreshold: 10, targetQty: 40, costPerUnit: 25 },
  { name: "Pizza Flour (Maida)", unit: "kg", defaultQty: 50, lowStockThreshold: 10, targetQty: 50, costPerUnit: 45 },
  { name: "Red Chilli Powder", unit: "kg", defaultQty: 30, lowStockThreshold: 5, targetQty: 30, costPerUnit: 280 },
  { name: "Salad Lettuce", unit: "kg", defaultQty: 10, lowStockThreshold: 2, targetQty: 10, costPerUnit: 180 },
  { name: "Tomato Ketchup", unit: "bottle", defaultQty: 20, lowStockThreshold: 5, targetQty: 20, costPerUnit: 125 },
  { name: "Tomato Pizza Sauce", unit: "ltr", defaultQty: 12, lowStockThreshold: 3, targetQty: 12, costPerUnit: 140 },
  { name: "Turmeric Powder", unit: "kg", defaultQty: 20, lowStockThreshold: 3, targetQty: 20, costPerUnit: 220 },
  // Extra raw materials for new test recipes
  { name: "Garlic Cloves", unit: "kg", defaultQty: 5, lowStockThreshold: 1, targetQty: 5, costPerUnit: 180 },
  { name: "Bell Peppers", unit: "kg", defaultQty: 8, lowStockThreshold: 2, targetQty: 8, costPerUnit: 120 },
  { name: "Garlic Bread Loaf", unit: "pcs", defaultQty: 30, lowStockThreshold: 8, targetQty: 30, costPerUnit: 35 },
];

// 2. In-house Prep Items (sub-recipes)
const PREP_ITEMS_DATA = [
  {
    name: "House Tomato Pizza Sauce",
    yieldQty: 1000,
    yieldUnit: "ml",
    ingredients: [
      { name: "Tomato Pizza Sauce", quantity: 850, unit: "ml" },
      { name: "Olive Oil", quantity: 50, unit: "ml" },
      { name: "Oregano Seasoning", quantity: 15, unit: "gm" },
      { name: "Red Chilli Powder", quantity: 10, unit: "gm" },
    ],
  },
  {
    name: "Garlic Butter Mix",
    yieldQty: 500,
    yieldUnit: "gm",
    ingredients: [
      { name: "Amul Butter", quantity: 15, unit: "cube" },
      { name: "Garlic Cloves", quantity: 80, unit: "gm" },
      { name: "Oregano Seasoning", quantity: 10, unit: "gm" },
    ],
  },
];

// 3. Menu Items (skips if already exists)
const MENU_ITEMS_DATA = [
  {
    name: "Margerita Pizza",
    category: "Pizza",
    price: 1249,
    variants: [
      { name: "Medium", price: 1249 },
      { name: "Large", price: 2299 },
    ],
  },
  {
    name: "Super Salad",
    category: "Salads & Sandwiches",
    price: 1050,
    variants: [],
  },
  {
    name: "Masala Maggi",
    category: "Quick Bites",
    price: 180,
    variants: [],
  },
  {
    name: "Cheese Garlic Bread",
    category: "Sides",
    price: 299,
    variants: [],
  },
  {
    name: "Farmhouse Pizza",
    category: "Pizza",
    price: 1499,
    variants: [
      { name: "Medium", price: 1499 },
      { name: "Large", price: 2599 },
    ],
  },
];

// 4. Recipes linking Menu Items -> Raw Inventory + In-House Prep Items
const RECIPES_DATA = [
  {
    menuItemName: "Margerita Pizza",
    variantName: "Medium",
    ingredients: [
      { name: "Pizza Base (Medium)", quantity: 1, unit: "pcs" },
      { name: "Mozzarella Cheese", quantity: 120, unit: "gm" },
      { name: "Olive Oil", quantity: 10, unit: "ml" },
      { name: "Oregano Seasoning", quantity: 5, unit: "gm" },
    ],
    prepItems: [{ name: "House Tomato Pizza Sauce", quantity: 80, unit: "ml" }],
  },
  {
    menuItemName: "Margerita Pizza",
    variantName: "Large",
    ingredients: [
      { name: "Pizza Base (Large)", quantity: 1, unit: "pcs" },
      { name: "Mozzarella Cheese", quantity: 180, unit: "gm" },
      { name: "Olive Oil", quantity: 15, unit: "ml" },
      { name: "Oregano Seasoning", quantity: 8, unit: "gm" },
    ],
    prepItems: [{ name: "House Tomato Pizza Sauce", quantity: 120, unit: "ml" }],
  },
  {
    menuItemName: "Super Salad",
    variantName: "",
    ingredients: [
      { name: "Salad Lettuce", quantity: 150, unit: "gm" },
      { name: "Bell Peppers", quantity: 50, unit: "gm" },
      { name: "Honey Mustard Dip", quantity: 40, unit: "ml" },
      { name: "Olive Oil", quantity: 15, unit: "ml" },
    ],
    prepItems: [],
  },
  {
    menuItemName: "Masala Maggi",
    variantName: "",
    ingredients: [
      { name: "Maggi Noodles", quantity: 1, unit: "packet" },
      { name: "Amul Butter", quantity: 1, unit: "cube" },
      { name: "Amul Cheese Cube", quantity: 1, unit: "cube" },
      { name: "Red Chilli Powder", quantity: 3, unit: "gm" },
      { name: "Turmeric Powder", quantity: 2, unit: "gm" },
    ],
    prepItems: [],
  },
  {
    menuItemName: "Cheese Garlic Bread",
    variantName: "",
    ingredients: [
      { name: "Garlic Bread Loaf", quantity: 1, unit: "pcs" },
      { name: "Mozzarella Cheese", quantity: 80, unit: "gm" },
      { name: "Oregano Seasoning", quantity: 3, unit: "gm" },
    ],
    prepItems: [{ name: "Garlic Butter Mix", quantity: 40, unit: "gm" }],
  },
  {
    menuItemName: "Farmhouse Pizza",
    variantName: "Medium",
    ingredients: [
      { name: "Pizza Base (Medium)", quantity: 1, unit: "pcs" },
      { name: "Mozzarella Cheese", quantity: 130, unit: "gm" },
      { name: "Bell Peppers", quantity: 70, unit: "gm" },
      { name: "Oregano Seasoning", quantity: 5, unit: "gm" },
    ],
    prepItems: [{ name: "House Tomato Pizza Sauce", quantity: 85, unit: "ml" }],
  },
  {
    menuItemName: "Farmhouse Pizza",
    variantName: "Large",
    ingredients: [
      { name: "Pizza Base (Large)", quantity: 1, unit: "pcs" },
      { name: "Mozzarella Cheese", quantity: 190, unit: "gm" },
      { name: "Bell Peppers", quantity: 100, unit: "gm" },
      { name: "Oregano Seasoning", quantity: 8, unit: "gm" },
    ],
    prepItems: [{ name: "House Tomato Pizza Sauce", quantity: 125, unit: "ml" }],
  },
];

async function run() {
  const uri = process.env.MONGO_URI || process.env.MONGODB_URI;
  if (!uri) throw new Error("Missing MONGO_URI / MONGODB_URI in .env");

  await mongoose.connect(uri);
  console.log("Connected to MongoDB.");

  const branchIdArg = process.argv[2];
  const branch: any = branchIdArg
    ? await Branch.findById(branchIdArg).lean()
    : await Branch.findOne({}).lean();

  if (!branch) throw new Error("No branch found.");

  const restaurant: any = await Restaurant.findById(branch.restaurantId).lean();
  if (!restaurant) throw new Error("Restaurant not found for branch.");

  const ownerId = restaurant.ownerId;
  const restaurantId = restaurant._id;
  const branchId = branch._id;

  console.log(`Target: ${restaurant.name} -> ${branch.name} (${branchId})`);

  // ── 1. INVENTORY (Create if missing, restock if at/near low stock) ──────────
  const invMap = new Map<string, any>();
  let invCreated = 0;
  let invRestocked = 0;
  let invSkipped = 0;

  for (const data of INVENTORY_DATA) {
    let existing: any = await InventoryItem.findOne({
      branchId,
      name: { $regex: `^${data.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
    });

    if (!existing) {
      existing = await InventoryItem.create({
        localId: `seed_${branchId}_${crypto.randomUUID().slice(0, 8)}`,
        branchId,
        name: data.name,
        quantity: data.defaultQty,
        unit: data.unit,
        unitFamily: getUnitFamily(data.unit),
        lowStockThreshold: data.lowStockThreshold,
        costPerUnit: data.costPerUnit,
      });
      invCreated++;
      console.log(`  [+] Inventory created: ${data.name} (${data.defaultQty} ${data.unit})`);
    } else {
      const threshold = Number(existing.lowStockThreshold ?? data.lowStockThreshold);
      const nearLowStock = Number(existing.quantity) <= threshold * 1.5;

      if (nearLowStock && Number(existing.quantity) < data.targetQty) {
        const oldQty = existing.quantity;
        existing.quantity = data.targetQty;
        await existing.save();
        invRestocked++;
        console.log(`  [↑] Inventory restocked: ${existing.name} (${oldQty} -> ${data.targetQty} ${existing.unit})`);
      } else {
        invSkipped++;
      }
    }

    invMap.set(data.name.toLowerCase(), existing);
  }
  console.log(`Inventory summary -> created: ${invCreated}, restocked: ${invRestocked}, unchanged: ${invSkipped}`);

  // ── 2. IN-HOUSE PREP ITEMS ──────────────────────────────────────────────────
  const prepMap = new Map<string, any>();
  let prepCreated = 0;

  for (const p of PREP_ITEMS_DATA) {
    const ingredients: any[] = [];
    let batchCost = 0;

    for (const ing of p.ingredients) {
      const inv = invMap.get(ing.name.toLowerCase());
      if (!inv) continue;
      const converted = areUnitsCompatible(ing.unit, inv.unit)
        ? convertUnit(ing.quantity, ing.unit, inv.unit)
        : ing.quantity;
      batchCost += converted * (Number(inv.costPerUnit) || 0);
      ingredients.push({
        inventoryItemId: inv._id,
        name: inv.name,
        quantity: ing.quantity,
        unit: ing.unit,
      });
    }

    const doc = await PrepItem.findOneAndUpdate(
      { branchId, name: p.name },
      {
        $set: {
          ownerId,
          yieldQty: p.yieldQty,
          yieldUnit: p.yieldUnit,
          ingredients,
          estimatedBatchCost: Math.round(batchCost * 100) / 100,
        },
      },
      { upsert: true, new: true }
    );
    prepMap.set(p.name.toLowerCase(), doc);
    prepCreated++;
  }
  console.log(`In-house prep items synced: ${prepCreated}`);

  // ── 3. MENU ITEMS & BRANCH MENU LINKS ───────────────────────────────────────
  const menuMap = new Map<string, any>();
  let menuCreated = 0;
  let menuLinksSynced = 0;

  for (const m of MENU_ITEMS_DATA) {
    let item: any = await Item.findOne({
      ownerId,
      name: { $regex: `^${m.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
    }).lean();

    if (!item) {
      let cat: any = await Category.findOne({
        restaurantId,
        name: { $regex: `^${m.category.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
      }).lean();

      if (!cat) {
        cat = await Category.create({
          ownerId,
          restaurantId,
          name: m.category,
          createdBy: ownerId,
        });
        console.log(`  [+] Category created: ${m.category}`);
      }

      item = await Item.create({
        ownerId,
        restaurantId,
        categoryId: cat._id,
        createdBy: ownerId,
        name: m.name,
        category: m.category,
        price: m.price,
        variants: m.variants,
        isVeg: true,
        isAvailable: true,
      });
      menuCreated++;
      console.log(`  [+] Menu item created: ${m.name}`);
    }

    // Link Item to this branch in the Menu collection so syncPull returns it
    await Menu.findOneAndUpdate(
      { branchId, itemId: item._id },
      {
        $setOnInsert: {
          branchId,
          itemId: item._id,
          categoryId: item.categoryId,
          isAvailable: true,
        },
      },
      { upsert: true, new: true }
    );
    menuLinksSynced++;

    menuMap.set(m.name.toLowerCase(), item);
  }
  console.log(
    `Menu items summary -> created: ${menuCreated}, branch Menu links synced: ${menuLinksSynced}`
  );

  // ── 4. RECIPES ──────────────────────────────────────────────────────────────
  let recipesSynced = 0;

  for (const r of RECIPES_DATA) {
    const menuItem = menuMap.get(r.menuItemName.toLowerCase());
    if (!menuItem) {
      console.warn(`  [!] Skipping recipe, menu item missing: ${r.menuItemName}`);
      continue;
    }

    let estimatedCost = 0;
    const ingredients: any[] = [];
    for (const ing of r.ingredients) {
      const inv = invMap.get(ing.name.toLowerCase());
      if (!inv) continue;
      const converted = areUnitsCompatible(ing.unit, inv.unit)
        ? convertUnit(ing.quantity, ing.unit, inv.unit)
        : ing.quantity;
      estimatedCost += converted * (Number(inv.costPerUnit) || 0);
      ingredients.push({
        inventoryItemId: inv._id,
        name: inv.name,
        quantity: ing.quantity,
        unit: ing.unit,
      });
    }

    const prepItems: any[] = [];
    for (const p of r.prepItems) {
      const prep = prepMap.get(p.name.toLowerCase());
      if (!prep) continue;
      const converted = areUnitsCompatible(p.unit, prep.yieldUnit)
        ? convertUnit(p.quantity, p.unit, prep.yieldUnit)
        : p.quantity;
      const ratio = converted / (Number(prep.yieldQty) || 1);
      estimatedCost += ratio * (Number(prep.estimatedBatchCost) || 0);
      prepItems.push({
        prepItemId: prep._id,
        name: prep.name,
        quantity: p.quantity,
        unit: p.unit,
      });
    }

    await Recipe.findOneAndUpdate(
      {
        branchId,
        menuItemId: menuItem._id,
        variantName: r.variantName,
      },
      {
        $set: {
          ownerId,
          restaurantId,
          menuItemName: menuItem.name,
          ingredients,
          prepItems,
          estimatedCost: Math.round(estimatedCost * 100) / 100,
        },
      },
      { upsert: true, new: true }
    );
    recipesSynced++;
  }

  console.log(`Done! Recipes synced: ${recipesSynced}`);
  await mongoose.disconnect();
}

run().catch(async (err) => {
  console.error("Seed failed:", err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});