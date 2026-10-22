"""Create an index, configure it, add documents, search, multi-search, read stats, delete.

Run: python3 walkthrough.py   (reads .env in this folder)
"""
import os

from env import load_env
from headband import hb, wait_for_task

load_env()
ADMIN = os.environ["HEADBAND_ADMIN_KEY"]
SEARCH = os.environ["HEADBAND_SEARCH_KEY"]
INDEX = os.environ.get("HEADBAND_INDEX", "products")

PRODUCTS = [
    {"id": 1, "title": "Trail running shoes", "brand": "Contoso", "category": "shoes", "price": 129},
    {"id": 2, "title": "Road running shoes", "brand": "Fabrikam", "category": "shoes", "price": 149},
    {"id": 3, "title": "Waterproof hiking boots", "brand": "Contoso", "category": "shoes", "price": 189},
    {"id": 4, "title": "Merino wool socks", "brand": "Northwind", "category": "accessories", "price": 19},
    {"id": 5, "title": "Lightweight rain jacket", "brand": "Fabrikam", "category": "jackets", "price": 159},
    {"id": 6, "title": "Insulated down jacket", "brand": "Contoso", "category": "jackets", "price": 249},
    {"id": 7, "title": "Running cap", "brand": "Northwind", "category": "accessories", "price": 25},
    {"id": 8, "title": "Trail running vest", "brand": "Fabrikam", "category": "accessories", "price": 99},
    {"id": 9, "title": "Approach shoes", "brand": "Northwind", "category": "shoes", "price": 139},
    {"id": 10, "title": "Fleece jacket", "brand": "Northwind", "category": "jackets", "price": 89},
]

created = hb("POST", "/v1/indexes", ADMIN, {"uid": INDEX, "primaryKey": "id"})
print("created:", created["indexUid"], "on", created["engine"])
wait_for_task(ADMIN, INDEX, created.get("taskUid"))

settings = hb("PATCH", f"/v1/indexes/{INDEX}/settings", ADMIN, {
    "searchableAttributes": ["title", "brand", "category"],
    "filterableAttributes": ["brand", "category", "price"],
    "sortableAttributes": ["price"],
})
wait_for_task(ADMIN, INDEX, settings.get("taskUid"))
print("settings applied")

added = hb("POST", f"/v1/documents?index={INDEX}&primaryKey=id", ADMIN, PRODUCTS)
wait_for_task(ADMIN, INDEX, added.get("taskUid"))
print("documents added:", len(PRODUCTS))

result = hb("POST", "/v1/search", SEARCH, {
    "index": INDEX,
    "q": "running",
    "filter": 'category = "shoes" AND price < 200',
    "sort": ["price:asc"],
})
print(f'search "running": {result["estimatedTotalHits"]} hits ->',
      ", ".join(f'{h["title"]} (${h["price"]})' for h in result["hits"]))

multi = hb("POST", "/v1/multi-search", SEARCH, {"queries": [
    {"indexUid": INDEX, "q": "jacket", "limit": 3},
    {"indexUid": INDEX, "q": "", "filter": 'brand = "Northwind"', "limit": 5},
]})
for r in multi["results"]:
    print(f'multi-search "{r["query"]}": {len(r.get("hits", []))} hits')

stats = hb("GET", f"/v1/indexes/{INDEX}/stats", ADMIN)
print("documents in index:", stats["numberOfDocuments"])

if os.environ.get("KEEP_INDEX") != "1":
    hb("DELETE", f"/v1/indexes/{INDEX}", ADMIN)
    print("deleted index")
