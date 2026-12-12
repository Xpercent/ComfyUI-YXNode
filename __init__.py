from server import PromptServer

from .backend.model_routes import register_routes
from .registration import NODE_CLASS_MAPPINGS, NODE_DISPLAY_NAME_MAPPINGS

register_routes(PromptServer.instance.routes)

WEB_DIRECTORY = "./web"

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
