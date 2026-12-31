import { shippingWindow, estimatedBackorderDispatchDate } from '../scripts/dispatch-message.js';
import { catalogOfferAvailability, ORDER_DELIVERY_LABEL } from './product-availability.ts';
import { STOCK_ESTIMATE } from './store-services.ts';

// A single calendar is used on the product detail, JSON-LD and discovery
// feeds. A backorder date is an estimate anchored to the same catalogue
// generation on the detail page and in the certified/legacy discovery feeds.
export function productDelivery(product: Record<string, any>, window = shippingWindow(), generatedAt?: string) {
  const availability = catalogOfferAvailability(product);
  const stocked = availability === 'in_stock';
  const backorderDispatch = availability === 'backorder' ? estimatedBackorderDispatchDate(generatedAt) : '';
  const deliveryEstimate = stocked
    ? `Odhad odoslania ${window.dispatchDate}; odhad doručenia ${window.arrivalFrom} až ${window.arrivalTo}. ${STOCK_ESTIMATE} Platí pre celú objednávku skladom. Box, výdajné miesto aj kuriér DPD/GLS.`
    : availability === 'backorder' ? ORDER_DELIVERY_LABEL + (backorderDispatch ? `; odhad odoslania ${backorderDispatch}` : '') : '';
  return {
    availability, deliveryEstimate,
    dispatchDate: stocked ? window.dispatchDate : backorderDispatch,
    arrivalFrom: stocked ? window.arrivalFrom : '',
    arrivalTo: stocked ? window.arrivalTo : '',
  };
}
