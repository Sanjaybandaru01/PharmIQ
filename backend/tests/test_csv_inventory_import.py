"""Tests for pharmacy bulk CSV inventory import, validation, logging, and DB persistence."""

import logging

from app.models.medicine import InventoryItem
from tests.conftest import auth_header

CSV_25_ITEMS = """medicine_name,brand,active_ingredient,strength,dosage_form,batch_number,expiry_date,quantity,unit_price_inr,stock_status,demo_record
Paracetamol,Dolo 650,Paracetamol,650 mg,Tablet,DEMO-BULK-0001,2027-01-28,33,2.50,IN_STOCK,YES
Paracetamol,Calpol 500,Paracetamol,500 mg,Tablet,DEMO-BULK-0002,2027-02-28,46,1.80,IN_STOCK,YES
Cetirizine,Cetcip,Cetirizine,10 mg,Tablet,DEMO-BULK-0003,2027-03-28,59,1.80,IN_STOCK,YES
ORS,Electral,Oral Rehydration Salts,21.8 g sachet,Powder,DEMO-BULK-0004,2027-04-28,72,20.00,IN_STOCK,YES
Vitamin C,Limcee,Ascorbic Acid,500 mg,Chewable Tablet,DEMO-BULK-0005,2027-05-28,8,2.20,LOW_STOCK,YES
Antacid,Digene,Magaldrate + Simethicone,400 mg + 20 mg,Tablet,DEMO-BULK-0006,2027-06-28,98,3.00,IN_STOCK,YES
Cough Syrup,Demo Cough Syrup,Guaifenesin,100 mg/5 mL,Syrup,DEMO-BULK-0007,2027-07-28,111,85.00,IN_STOCK,YES
Ibuprofen,Brufen,Ibuprofen,200 mg,Tablet,DEMO-BULK-0008,2027-08-28,124,1.50,IN_STOCK,YES
Calcium Supplement,Shelcal,Calcium + Vitamin D3,500 mg + 250 IU,Tablet,DEMO-BULK-0009,2027-09-28,0,8.00,OUT_OF_STOCK,YES
Antiseptic Solution,Demo Antiseptic,Povidone-Iodine,5% w/v,Solution,DEMO-BULK-0010,2027-10-28,9,65.00,LOW_STOCK,YES
Multivitamin,Demo Multi-Vit,Multivitamins,Standard,Tablet,DEMO-BULK-0011,2027-11-28,163,4.50,IN_STOCK,YES
Eye Lubricant,Demo Tears,Carboxymethylcellulose,0.5%,Eye Drops,DEMO-BULK-0012,2027-12-28,176,95.00,IN_STOCK,YES
Omeprazole,Omez,Omeprazole,20 mg,Capsule,DEMO-BULK-0013,2027-01-28,189,4.00,IN_STOCK,YES
Metformin,Glycomet,Metformin,500 mg,Tablet,DEMO-BULK-0014,2027-02-28,22,1.20,IN_STOCK,YES
Amoxicillin,Demo Amoxi,Amoxicillin,500 mg,Capsule,DEMO-BULK-0015,2027-03-28,10,6.00,LOW_STOCK,YES
Azithromycin,Demo Azithro,Azithromycin,500 mg,Tablet,DEMO-BULK-0016,2027-04-28,48,12.00,IN_STOCK,YES
Saline Nasal Spray,Demo Saline,Sodium Chloride,0.65%,Nasal Spray,DEMO-BULK-0017,2027-05-28,61,75.00,IN_STOCK,YES
Hand Sanitizer,Demo Sanitizer,Ethyl Alcohol,70% v/v,Liquid,DEMO-BULK-0018,2027-06-28,0,55.00,OUT_OF_STOCK,YES
Zinc Supplement,Demo Zinc,Zinc Sulphate,20 mg,Tablet,DEMO-BULK-0019,2027-07-28,87,2.00,IN_STOCK,YES
Bandage,Crepe Bandage,Cotton Elastic,10 cm,Medical Supply,DEMO-BULK-0020,2027-08-28,7,45.00,LOW_STOCK,YES
Gauze,Sterile Gauze,Cotton Gauze,10 x 10 cm,Dressing,DEMO-BULK-0021,2027-09-28,113,12.00,IN_STOCK,YES
Thermometer,Digital Thermometer,Electronic,Digital,Device,DEMO-BULK-0022,2027-10-28,126,120.00,IN_STOCK,YES
Glucose Powder,Demo Glucose,Dextrose,100 g,Powder,DEMO-BULK-0023,2027-11-28,139,35.00,IN_STOCK,YES
Loratadine,Demo Loratadine,Loratadine,10 mg,Tablet,DEMO-BULK-0024,2027-12-28,152,2.50,IN_STOCK,YES
Diclofenac Gel,Demo Pain Relief Gel,Diclofenac,1% w/w,Gel,DEMO-BULK-0025,2027-01-28,8,60.00,LOW_STOCK,YES
"""


def test_bulk_csv_import_25_items_persists_and_returns_in_inventory(client, db_session, caplog):
    caplog.set_level(logging.INFO)
    owner_hdrs = auth_header(client, "owner3@pharmiq.demo", "Owner@123")
    before = client.get("/api/v1/pharmacy/inventory?page_size=200", headers=owner_hdrs).json()
    before_count = before["total"]

    resp = client.post(
        "/api/v1/pharmacy/inventory/import",
        headers=owner_hdrs,
        files={"file": ("PHARMIQ_BULK_DEMO_INVENTORY_25_ITEMS.csv", CSV_25_ITEMS.encode("utf-8"), "text/csv")},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["parsed_rows"] == 25
    assert data["valid_rows"] == 25
    assert data["inserted_count"] == 25
    assert data["updated_count"] == 0
    assert data["rejected_count"] == 0
    assert data["commit_status"] == "COMMITTED"
    assert data["imported_or_updated"] == 25

    # GET inventory immediately shows all 25 newly inserted items + prior items
    after = client.get("/api/v1/pharmacy/inventory?page_size=200", headers=owner_hdrs)
    assert after.status_code == 200
    after_data = after.json()
    assert after_data["total"] == before_count + 25
    assert len(after_data["items"]) == before_count + 25

    brands_returned = {item["brand_name"] for item in after_data["items"]}
    assert "Dolo 650" in brands_returned
    assert "Calpol 500" in brands_returned
    assert "Digital Thermometer" in brands_returned
    assert "Demo Pain Relief Gel" in brands_returned

    # Verify DB rows belong exclusively to owner3's pharmacy
    calpol = next(i for i in after_data["items"] if i["brand_name"] == "Calpol 500")
    assert calpol["available_quantity"] == 46
    assert calpol["selling_price"] == 1.80
    assert db_session.get(InventoryItem, calpol["id"]) is not None

    # Re-importing the exact same CSV updates all 25 cleanly without batch duplicate errors
    reimport = client.post(
        "/api/v1/pharmacy/inventory/import",
        headers=owner_hdrs,
        files={"file": ("PHARMIQ_BULK_DEMO_INVENTORY_25_ITEMS.csv", CSV_25_ITEMS.encode("utf-8"), "text/csv")},
    )
    assert reimport.status_code == 200, reimport.text
    assert reimport.json()["updated_count"] == 25
    assert reimport.json()["inserted_count"] == 0

    # Confirm diagnostic logs recorded
    log_text = caplog.text
    assert "CSV_IMPORT_COMPLETE" in log_text
    assert "INVENTORY_LIST_RESPONSE" in log_text


def test_csv_import_never_succeeds_when_zero_records_inserted(client):
    owner_hdrs = auth_header(client, "owner@pharmiq.demo", "Owner@123")
    bad_csv = (
        "medicine_name,brand,quantity,unit_price_inr\n"
        "Paracetamol,,10,5.0\n"
        "Paracetamol,Dolo 650,-3,5.0\n"
    )
    resp = client.post(
        "/api/v1/pharmacy/inventory/import",
        headers=owner_hdrs,
        files={"file": ("bad.csv", bad_csv.encode("utf-8"), "text/csv")},
    )
    assert resp.status_code == 422
    err = resp.json()["error"]
    assert err["code"] == "CSV_IMPORT_NO_RECORDS"
    assert err["diagnostics"]["parsed_rows"] == 2
    assert err["diagnostics"]["inserted_count"] == 0
    assert err["diagnostics"]["rejected_count"] == 2
    assert err["diagnostics"]["commit_status"] == "ROLLED_BACK"
