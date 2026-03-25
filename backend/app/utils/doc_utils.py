"""
Shared MongoDB document utilities.
Used across billing, advance, cash_flow, and other routers.
"""
from bson import ObjectId


def sanitize_doc(doc):
    """Convert MongoDB document to JSON-serializable dict.
    Recursively converts ObjectId to str, handles nested dicts and lists.
    """
    if doc is None:
        return None
    if isinstance(doc, list):
        return [sanitize_doc(d) for d in doc]
    if isinstance(doc, dict):
        result = {}
        for k, v in doc.items():
            if isinstance(v, ObjectId):
                result[k] = str(v)
            elif isinstance(v, dict):
                result[k] = sanitize_doc(v)
            elif isinstance(v, list):
                result[k] = sanitize_doc(v)
            else:
                result[k] = v
        return result
    if isinstance(doc, ObjectId):
        return str(doc)
    return doc
