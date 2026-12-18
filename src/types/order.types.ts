import type { ObjectId, WithId } from "mongodb";

import type {
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
} from "../constants/domain.js";
import type { BetterAuthUserId, Timestamps } from "./common.types.js";

export interface OrderItem {
  productId: ObjectId;
  name: string;
  imageUrl: string;
  price: number;
  unit: string;
  quantity: number;
}

export interface DeliveryInformation {
  customerName: string;
  contactNumber: string;
  address: string;
}

export interface Order extends Timestamps {
  orderNumber: string;
  customerId: BetterAuthUserId;
  storeId: ObjectId;
  storeManagerId: BetterAuthUserId;
  items: OrderItem[];
  subtotal: number;
  discount: number;
  deliveryCharge: number;
  totalPayable: number;
  deliveryInfo: DeliveryInformation;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
}

export type OrderDocument = WithId<Order>;
