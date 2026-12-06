from urllib.parse import parse_qs, urlparse

from django.test import Client, TestCase, override_settings
from django.urls import reverse


@override_settings(
    SOCIAL_AUTH_AUTH0_DOMAIN="auth.example.com",
    SOCIAL_AUTH_AUTH0_KEY="test-client",
)
class SignInTests(TestCase):
    def test_protected_page_can_start_csrf_protected_auth0_login(self):
        client = Client(enforce_csrf_checks=True)
        response = client.get("/live/", follow=True)
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'method="post"')
        self.assertContains(response, 'value="/live/"')

        response = client.post(
            reverse("social:begin", args=["auth0"]),
            {"csrfmiddlewaretoken": client.cookies["csrftoken"].value, "next": "/live/"},
        )
        self.assertEqual(response.status_code, 302)
        destination = urlparse(response.url)
        self.assertEqual(destination.netloc, "auth.example.com")
        self.assertEqual(destination.path, "/authorize")
        self.assertTrue(parse_qs(destination.query)["state"])

    def test_login_cannot_start_without_csrf_token(self):
        client = Client(enforce_csrf_checks=True)
        response = client.post(reverse("social:begin", args=["auth0"]))
        self.assertEqual(response.status_code, 403)
