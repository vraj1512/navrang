"""
Pydantic Models for Data Validation

All request/response models organized by domain.
"""

from .common import PaginatedResponse
from .user import (
    UserRole, User, UserCreate, UserLogin, UserPermissionsUpdate,
    PasswordChange, AdminPasswordChange, Token, TokenData
)
from .approval import ApprovalStatus, PendingApproval, ApprovalResponse, ModuleSettings
from .customer import Customer, CustomerCreate, SalesEntry, SalesEntryCreate
from .customer_crm import (
    CustomerInteractionType, CustomerInteractionOutcome, CustomerInteractionCreate,
    CustomerInteraction, CustomerInteractionComplete, CustomerAIProposalKind,
    CustomerAIProposalCreate, CustomerAIProposal, CustomerAIProposalReview,
)
from .debit import CustomerDebit, CustomerDebitCreate, CustomerDebitUpdate, CustomerDebitPayment, CustomerDebitPaymentCreate
from .installment import (
    InstallmentPlan, InstallmentPlanCreate, InstallmentPlanUpdate,
    InstallmentSchedule, InstallmentPayment, InstallmentPaymentCreate,
    generate_installment_schedule
)
from .notification import PaymentReminder, PaymentReminderCreate
from .supplier import Supplier, SupplierCreate
from .jewellery import JewelleryItem, JewelleryEntry, JewelleryEntryCreate
from .settlement import SettlementType, Settlement, SettlementCreate, LedgerSummary

__all__ = [
    # Common
    'PaginatedResponse',
    # User
    'UserRole', 'User', 'UserCreate', 'UserLogin', 'UserPermissionsUpdate',
    'PasswordChange', 'AdminPasswordChange', 'Token', 'TokenData',
    # Approval
    'ApprovalStatus', 'PendingApproval', 'ApprovalResponse', 'ModuleSettings',
    # Customer
    'Customer', 'CustomerCreate', 'SalesEntry', 'SalesEntryCreate',
    'CustomerInteractionType', 'CustomerInteractionOutcome', 'CustomerInteractionCreate',
    'CustomerInteraction', 'CustomerInteractionComplete', 'CustomerAIProposalKind',
    'CustomerAIProposalCreate', 'CustomerAIProposal', 'CustomerAIProposalReview',
    # Debit
    'CustomerDebit', 'CustomerDebitCreate', 'CustomerDebitUpdate',
    'CustomerDebitPayment', 'CustomerDebitPaymentCreate',
    # Installment
    'InstallmentPlan', 'InstallmentPlanCreate', 'InstallmentPlanUpdate',
    'InstallmentSchedule', 'InstallmentPayment', 'InstallmentPaymentCreate',
    'generate_installment_schedule',
    # Notification
    'PaymentReminder', 'PaymentReminderCreate',
    # Supplier
    'Supplier', 'SupplierCreate',
    # Jewellery
    'JewelleryItem', 'JewelleryEntry', 'JewelleryEntryCreate',
    # Settlement
    'SettlementType', 'Settlement', 'SettlementCreate', 'LedgerSummary',
]
