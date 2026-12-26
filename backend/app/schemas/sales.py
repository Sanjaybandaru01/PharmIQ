"""Pydantic schemas for pharmacy billing and sales transactions."""

from typing import List, Optional

from pydantic import BaseModel, Field


class SaleItemInput(BaseModel):
    inventory_item_id: str
    quantity: int = Field(gt=0, le=10000)


class SaleCreateRequest(BaseModel):
    customer_name: Optional[str] = Field(default=None, max_length=160)
    customer_contact: Optional[str] = Field(default=None, max_length=24)
    discount_pct: float = Field(default=0.0, ge=0.0, le=100.0)
    idempotency_key: Optional[str] = Field(default=None, max_length=80)
    items: List[SaleItemInput] = Field(min_length=1)
