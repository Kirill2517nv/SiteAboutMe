from django.urls import path

from . import views

app_name = 'themes'

urlpatterns = [
    path('select/', views.select, name='select'),
    path('primitives/', views.primitives, name='primitives'),
]
