import { shippingWindow } from '../scripts/dispatch-message.js';
import { catalogOfferAvailability, ORDER_DELIVERY_LABEL } from './product-availability.ts';
import { STOCK_ESTIMATE } from './store-services.ts';

// A single calendar is used on the product detail, JSON-LD and discovery
// feeds. Absolute dates apply only to a currently stocked single unit, an
// entirely stocked order and timely non-bank-transfer payment.
export function productDelivery(product: Record<string, any>, window = shippingWindow()) {
  const availability = catalogOfferAvailability(product);
  const stocked = availability === 'in_stock';
  const deliveryEstimate = stocked
    ? `Odhad odoslania ${window.dispatchDate}; odhad doručenia ${window.arrivalFrom} až ${window.arrivalTo}. ${STOCK_ESTIMATE} Platí pre celú objednávku skladom. Box, výdajné miesto aj kuriér DPD/GLS.`
    : availability === 'backorder' ? ORDER_DELIVERY_LABEL : '';
  return {
    availability, deliveryEstimate,
    dispatchDate: stocked ? window.dispatchDate : '',
    arrivalFrom: stocked ? window.arrivalFrom : '',
    arrivalTo: stocked ? window.arrivalTo : '',
  };
}
