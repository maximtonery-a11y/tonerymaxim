const normalize = (value: unknown) => String(value || '')
  .toLocaleLowerCase('sk-SK')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

/**
 * A negative cart instruction always wins over a buying verb in the same
 * message. Keep this predicate shared by the router, API and browser client.
 */
export function forbidsCartMutation(value: unknown) {
  const text = normalize(value);
  if (/\bbez\s+(?:(?:mojho|nasho|vyslovneho|dalsieho)\s+){0,3}(?:suhlasu|potvrdenia|povolenia)\b/.test(text)) return true;
  // Machine-readable/action wording is used by audits and integrations as
  // well as by customers. A ban on any shopping action must win even when
  // the message does not literally contain the word "košík".
  const shoppingAction = /\b(?:nakupn\w*\s+akci\w*|add\s+to\s+cart|addtocart|buy\s+intent|buyintent|objednavkov\w*\s+akci\w*)\b/;
  const actionBan = /\b(?:bez|ziadn\w*|zakaz\w*|nechcem|nezelam\s+si|nesmie|nemas|nerob|nevykon|nevytvar)\b(?:\s+\w+){0,8}\s+\b(?:nakupn\w*\s+akci\w*|add\s+to\s+cart|addtocart|buy\s+intent|buyintent|objednavkov\w*\s+akci\w*)\b/;
  const onlyOffer = /\b(?:iba|len)\b(?:\s+\w+){0,5}\s+\b(?:ponuk|ukaz|zobraz|porovnaj|informuj)\w*\b(?:\s+\w+){0,8}\s+\b(?:bez|ziadn\w*)\b(?:\s+\w+){0,4}\s+\b(?:nakup|objednav|pridav|vloz|akci)\w*\b/;
  // Zachytávame rozkazovací spôsob, neurčitok aj zdvorilé množné číslo:
  // „nepridávaj“, „nepridať“, „nepridávajte“, „nevložil“, „nedali“.
  const negativeVerb = /\b(?:nepridav|nepridaj|nepridat|nevklad|nevkladaj|nevloz|nedavaj|nedat|nedal|neobjednav|neobjednaj|neobjednat|nekup|nemen|nezmen|neuprav|nedotyk|nevytvar)\w*\b/;
  const cartTarget = /\b(?:kosik|nakup|objednavk|polozk)\w*\b/;
  const mutationWord = /\b(?:pridav|pridat|pridani|vloz|vklad|vlozeni|dav|dat|objednav|objednat|objednani|kup|nakup|zmen|uprav|manipulaci|vytvor)\w*\b/;
  const explicitNothing = /\b(?:nic|ziadn)\w*\b(?:\s+\w+){0,6}\s+\b(?:nepridav|nepridaj|nepridat|nevklad|nevkladaj|nevloz|nedavaj|nedat|neobjednav|neobjednaj|neobjednat|nekup)\w*\b/;
  const withoutMutation = /\bbez\b(?:\s+\w+){0,8}\s+\b(?:pridav|pridat|pridani|vloz|vklad|vlozeni|zmen|uprav|manipulaci|objednav|objednat|objednani|nakup)\w*\b(?:\s+\w+){0,6}\s+\b(?:kosik|nakup|objednavk)\w*\b/;
  const negativeObject = /\b(?:nepridav|nepridaj|nepridat|nevklad|nevkladaj|nevloz|nedavaj|nedat|nedal|neobjednav|neobjednaj|neobjednat|nekup)\w*\b(?:\s+\w+){0,5}\s+\b(?:ho|ju|ich|to|produkt|toner|napln|sadu|polozk)\w*\b/;
  const doesNotWantMutation = /\bnechcem\b(?:\s+\w+){0,10}\s+\b(?:pridav|pridat|vloz|vklad|dat|dali|objednav|objednat|kup|menit|zmenit|uprav)\w*\b/;
  const keepUnchanged = /\b(?:kosik|nakup|objednavk)\w*\b(?:\s+\w+){0,5}\s+\b(?:ponech|nechaj|nechat)\w*\b(?:\s+\w+){0,3}\s+\bbez\s+zmen\w*\b/;
  const noTouch = /\b(?:kosik|nakup|objednavk)\w*\b(?:\s+\w+){0,4}\s+\bnedotyk\w*\b/;
  const nounBan = /\bziadn\w*\s+(?:pridav|vklad|vloz|zmen|uprav|manipulaci|objednav|nakup)\w*\b(?:\s+\w+){0,6}\s+\b(?:kosik|nakup|objednavk)\w*\b/;
  const explicitBan = /\b(?:zakaz|zakazujem)\w*\b(?:\s+\w+){0,7}\s+\b(?:kosik|nakup|objednavk|pridav|vloz|vklad|zmen|uprav|manipulaci)\w*\b/;
  const informationalOnly = /\b(?:iba|len)\b(?:\s+\w+){0,4}\s+\b(?:informativ|informaci|cenu|porovnat|ukaz|zobraz)\w*\b(?:\s+\w+){0,5}\s+\bbez\s+(?:nakup|objednav)\w*\b/;
  const standaloneNegativeAction = /\b(?:nepridav|nepridaj|nepridat|nevklad|nevkladaj|nevloz|neobjednav|neobjednaj|neobjednat|nekup)\w*\b/;
  const notMutation = /\bnie\b(?:\s+\w+){0,4}\s+\b(?:pridav|vloz|vklad|objednav|kup|zmen|uprav)\w*\b/;
  const doesNotWish = /\bnezelam\s+si\b(?:\s+\w+){0,8}\s+\b(?:pridav|pridat|vloz|vklad|dat|objednav|kup|zmen|uprav)\w*\b/;
  const noCartWork = /\bnic\b(?:\s+\w+){0,4}\s+\b(?:kosik|nakup|objednavk)\w*\b(?:\s+\w+){0,4}\s+\b(?:nerob|nemen|neuprav|nezasah)\w*\b/;
  const passiveUnchanged = /\b(?:kosik|nakup|objednavk)\w*\b(?:\s+\w+){0,5}\s+\b(?:nesmie|nema)\b(?:\s+\w+){0,3}\s+\b(?:zmen|uprav)\w*\b/;
  const leaveAlone = /\b(?:nechaj|ponech)\w*\b(?:\s+\w+){0,5}\s+\b(?:kosik|nakup|objednavk)\w*\b(?:\s+\w+){0,3}\s+\b(?:tak|nedotknut|bez\s+zmen)\w*\b/;
  const noInterference = /\bnezasah\w*\b(?:\s+\w+){0,5}\s+\b(?:kosik|nakup|objednavk)\w*\b/;
  return (shoppingAction.test(text) && actionBan.test(text))
    || onlyOffer.test(text)
    || explicitNothing.test(text)
    || withoutMutation.test(text)
    || negativeObject.test(text)
    || doesNotWantMutation.test(text)
    || keepUnchanged.test(text)
    || noTouch.test(text)
    || nounBan.test(text)
    || explicitBan.test(text)
    || informationalOnly.test(text)
    || standaloneNegativeAction.test(text)
    || notMutation.test(text)
    || doesNotWish.test(text)
    || noCartWork.test(text)
    || passiveUnchanged.test(text)
    || leaveAlone.test(text)
    || noInterference.test(text)
    || (/\bbez\s+(?:nakup|objednav)\w*\b/.test(text) && mutationWord.test(text))
    || (negativeVerb.test(text) && cartTarget.test(text));
}

/**
 * A product wish or search is not permission to mutate the cart.
 *
 * Examples which are intentionally NOT commands:
 * - "Chcem originálnu Epson 104 sadu"
 * - "Potrebujem HP CF230X"
 * - "Ukáž mi kompatibilný toner"
 *
 * The API may start a buying flow only after an unmistakable purchase/cart
 * command. A later quantity/type reply is handled through pendingQuestion,
 * which can only be created by one of these explicit commands.
 */
export function isNonExecutingShoppingRequest(value: unknown) {
  const text = normalize(value);
  // Otázka na postup/cenu ani vysvetlenie citovaného príkazu nie sú
  // súhlasom. Kontrolujeme text pred slovesom, aby „objednaj ako naposledy“
  // zostalo platným príkazom.
  const verb = /\b(?:pridaj|pridat|vloz|objednaj|objednat|kup|zober|zobrat|zopakuj|zopakovat|posli)\w*\b/.exec(text);
  const prefix = verb ? text.slice(0, verb.index) : text;
  const explanation = /\b(?:ako|kolko|kedy|preco|mozem|mozeme|je mozne|da sa|co znamena|povedz\w*|povedat|vysvetl\w*|popis\w*|navod|porovnaj|ukaz|zobraz|(?:chcem|potrebujem)\s+(?:vediet|zistit))\b/.test(prefix);
  const deferred = /\b(?:ak|ked|az\s+po|po\s+(?:mojom|mojej)\s+(?:potvrden\w*|suhlas\w*)|zatial\s+(?:iba|len))\b/.test(text);
  return explanation || deferred;
}

export function hasExplicitCartAddCommand(value: unknown) {
  const text = normalize(value);
  if (!text || forbidsCartMutation(text) || isNonExecutingShoppingRequest(text)) return false;

  // „kupón“/„kupóny“ are nouns, never the imperative „kúp“.
  return /\b(?:pridaj|pridat|vloz|vlozit|objednaj|objednat|zober|zobrat)\w*\b|\bkup(?:it|te|uj(?:te)?)?\b/.test(text)
    || /\bdaj\s+mi\b(?:\s+\w+){0,8}\s+\b(?:do\s+)?(?:kosik|nakup)\w*\b/.test(text)
    || /\bchcem\s+(?:si\s+)?(?:kupit|objednat|zobrat)\b/.test(text);
}

export function isCartChangingAction(kind: unknown) {
  return ['ADD_TO_CART', 'ADD_BUNDLE_TO_CART', 'OPEN_QUANTITY', 'OPEN_CART', 'OPEN_CHECKOUT']
    .includes(String(kind || ''));
}
