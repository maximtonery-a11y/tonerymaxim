"""Private shadow fail-closed change guard; does not write or publish anything."""
from decimal import Decimal
from email.utils import parsedate_to_datetime
from math import ceil

def summary(rows, meta):
    return {'schema':1,'generation':meta['source_generation'],'rows':{
        r['id']:{'sku':r['sku'],'price':str(Decimal(r['price'].replace(' EUR',''))),'availability':r['availability']}
        for r in rows}}

def check(old,new):
    a=old['rows'];b=new['rows']; common=a.keys() & b.keys()
    if parsedate_to_datetime(new['generation']) < parsedate_to_datetime(old['generation']):
        raise ValueError('Continuity hold: source generation regressed')
    removed=len(a.keys()-b.keys());added=len(b.keys()-a.keys())
    # Conservative test thresholds, review before production; individual valid changes pass.
    loss_limit=max(25,ceil(len(a)*.05))
    if removed>=loss_limit or added>=loss_limit:
        raise ValueError(f'Continuity hold: unexpected catalogue churn (removed={removed}, added={added}, limit={loss_limit})')
    swapped=sum(a[i]['sku']!=b[i]['sku'] for i in common)
    if swapped>=loss_limit:
        raise ValueError(f'Continuity hold: mass SKU identity change ({swapped})')
    severe=sum(Decimal(a[i]['price'])>0 and abs(Decimal(b[i]['price'])/Decimal(a[i]['price'])-1)>=Decimal('.50') for i in common)
    if severe>=max(25,ceil(len(common)*.05)):
        raise ValueError(f'Continuity hold: mass price change >=50% ({severe})')
    stock_drop=sum(a[i]['availability']=='in_stock' and b[i]['availability']!='in_stock' for i in common)
    prior_stock=sum(a[i]['availability']=='in_stock' for i in common)
    if stock_drop>=max(25,ceil(prior_stock*.20)):
        raise ValueError(f'Continuity hold: mass stock drop ({stock_drop})')
    return {'removed':removed,'added':added,'sku_changes':swapped,'large_price_changes':severe,'stock_drops':stock_drop}
