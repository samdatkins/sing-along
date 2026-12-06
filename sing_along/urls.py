"""sing_along URL Configuration

The `urlpatterns` list routes URLs to views. For more information please see:
    https://docs.djangoproject.com/en/3.2/topics/http/urls/
Examples:
Function views
    1. Add an import:  from my_app import views
    2. Add a URL to urlpatterns:  path('', views.home, name='home')
Class-based views
    1. Add an import:  from other_app.views import Home
    2. Add a URL to urlpatterns:  path('', Home.as_view(), name='home')
Including another URLconf
    1. Import the include() function: from django.urls import include, path
    2. Add a URL to urlpatterns:  path('blog/', include('blog.urls'))
"""

from django.contrib import admin
from django.contrib.auth.decorators import login_required
from django.urls import include, path, re_path
from django.views.generic import RedirectView, TemplateView

from sing_along import views

urlpatterns = [
    path("sign-in/", TemplateView.as_view(template_name="sign_in.html"), name="sign-in"),
    path("", include("social_django.urls")),
    path(
        "",
        RedirectView.as_view(pattern_name="react", permanent=True),
        name="index",
    ),
    path("logout/", login_required(views.logout), name="logout"),
    path("redir/", login_required(views.redirector), name="redir"),
    path("api/", include("api.urls")),
    path("admin/", admin.site.urls),
    re_path(
        r"^live/*",
        login_required(views.react),
        name="react",
    ),
]
